<?php
/**
 * backend/ChatService.php
 *
 * O "cérebro" do chatbot. É a ÚNICA classe que conhece o fluxo completo:
 *
 *   1. garante uma conversa em chat_conversations
 *   2. salva a mensagem do usuário em chat_messages
 *   3. decide a resposta (MANUAL → IA → padrão)
 *   4. salva a resposta do bot em chat_messages
 *   5. devolve tudo pronto para o endpoint só ecoar como JSON
 *
 * O assunto da mensagem vem de Core\Intencao; os textos e a chamada à IA, de
 * chat_helpers.php.
 */

use Core\Config;
use Core\Connect;
use Core\Intencao;
use Models\ChatMessage;
use Models\ChatbotOption;
use Models\Produto;

class ChatService
{
    private const MAX_CARACTERES = 1000;

    /** Perguntas maiores que isso vão primeiro à IA, que lida melhor com nuances. */
    private const PALAVRAS_RESPOSTA_PRONTA = 12;

    /** Itens que a resposta oferece para adicionar ao carrinho. */
    private const MAX_PRODUTOS = 6;

    /** Assuntos que terminam com o botão do WhatsApp. */
    private const COM_WHATSAPP = ['atendimento', 'restricoes', 'retirada', 'delivery'];

    private \PDO $pdo;
    private ChatMessage $mensagens;
    private ChatbotOption $opcoes;

    public function __construct()
    {
        $this->pdo       = Connect::getInstance();
        $this->mensagens = new ChatMessage();
        $this->opcoes    = new ChatbotOption();
    }

    /**
     * Processa uma mensagem do usuário e devolve a resposta do bot.
     *
     * A conversa é identificada por um token aleatório, e não pelo id: ids
     * são sequenciais e permitiriam escrever na conversa de outra pessoa.
     *
     * @param  string      $mensagem Texto digitado pelo usuário
     * @param  string|null $token    Token da conversa (null na 1ª mensagem)
     * @param  bool        $opcionais A pessoa permitiu gravar a conversa e usar IA?
     * @return array { sucesso, token, texto, tipo, whatsapp, produtos }
     * @throws \InvalidArgumentException se a mensagem for inválida
     */
    public function handleMessage(string $mensagem, ?string $token = null, bool $opcionais = false): array
    {
        $mensagem = trim($mensagem);
        if ($mensagem === '') {
            throw new \InvalidArgumentException('Escreva uma mensagem para eu poder ajudar.');
        }
        if (mb_strlen($mensagem) > self::MAX_CARACTERES) {
            throw new \InvalidArgumentException('Mensagem muito longa (máx. ' . self::MAX_CARACTERES . ' caracteres).');
        }

        // Sem permissão: responde sem gravar nada e sem enviar a terceiros.
        if (!$opcionais) {
            return [
                'sucesso' => true,
                'token'   => null,
            ] + ($this->respostaPronta($mensagem) ?? self::resposta(respostaSemPermissao(), whatsapp: true));
        }

        $conversationId = $token !== null ? $this->buscarConversa($token) : null;
        if ($conversationId === null) {
            [$conversationId, $token] = $this->criarConversa();
        }

        // O histórico é lido antes de salvar a mensagem atual, que vai à parte.
        $historico = $this->mensagens->ultimas($conversationId, (int) Config::get('CHATBOT_HISTORICO'));
        $this->mensagens->salvar($conversationId, $mensagem, 'user');

        $resposta = $this->gerarResposta($mensagem, $historico);

        $this->mensagens->salvar($conversationId, $resposta['texto'], $resposta['tipo']);

        return [
            'sucesso' => true,
            'token'   => $token, // o front guarda e reenvia
        ] + $resposta;
    }

    /**
     * Ordem de prioridade: MANUAL → IA → padrão. Em perguntas longas a IA vem
     * antes, e a resposta pronta fica de reserva se ela falhar.
     */
    private function gerarResposta(string $mensagem, array $historico): array
    {
        $pronta = $this->respostaPronta($mensagem);
        $longa  = Intencao::totalPalavras($mensagem) > self::PALAVRAS_RESPOSTA_PRONTA;

        if ($pronta !== null && (!$longa || $pronta['whatsapp'])) {
            return $pronta;
        }

        if (Config::get('CHATBOT_USE_AI')) {
            $prompt  = montarPromptSistema((new Produto())->listarDisponiveis());
            $textoIA = trim((string) chamarOpenRouter($prompt, $historico, $mensagem));
            if ($textoIA !== '') {
                return self::resposta($textoIA, 'ai');
            }
        }

        return $pronta ?? self::resposta(respostaPadraoTexto(), whatsapp: true);
    }

    /** Resposta manual para a mensagem, ou null se nenhum assunto casar. */
    private function respostaPronta(string $mensagem): ?array
    {
        $cardapio = (new Produto())->listarDisponiveis();
        [$assunto, $citados] = Intencao::detectar($mensagem, $cardapio) ?? [null, []];

        if ($assunto === null) {
            return null;
        }
        if ($assunto === 'produto') {
            $citados = array_slice($citados, 0, self::MAX_PRODUTOS);
            return self::resposta(respostaProdutos($citados), produtos: $citados);
        }

        $texto = $this->textoManual($assunto, $cardapio);

        return $texto !== null
            ? self::resposta($texto, whatsapp: in_array($assunto, self::COM_WHATSAPP, true))
            : null;
    }

    /**
     * Preços, taxas e horários são montados a partir do banco e das regras da
     * loja, para nunca divergirem do que o pedido aplica. Os demais textos podem
     * ser editados em chatbot_options; se a linha faltar, usamos o embutido.
     */
    private function textoManual(string $assunto, array $cardapio): ?string
    {
        return match ($assunto) {
            'cardapio' => respostaCardapio($cardapio),
            'precos'   => respostaPrecos($cardapio),
            'delivery' => respostaDelivery(),
            'horarios' => respostaHorarios(),
            default    => $this->opcoes->buscarPorIntencao($assunto)
                       ?? respostaManualFallback($assunto),
        };
    }

    /**
     * @param bool  $whatsapp Mostrar o botão "Falar no WhatsApp"?
     * @param array $produtos Itens com botão para adicionar ao carrinho
     */
    private static function resposta(string $texto, string $tipo = 'bot', bool $whatsapp = false, array $produtos = []): array
    {
        return [
            'texto'    => $texto,
            'tipo'     => $tipo, // 'bot' (manual) ou 'ai'
            'whatsapp' => $whatsapp,
            'produtos' => array_map(static fn(array $p): array => [
                'produto_id' => (int) $p['id'],
                'nome'       => $p['nome'],
                'preco'      => (float) $p['preco'],
                'imagem'     => $p['imagem'],
            ], $produtos),
        ];
    }

    // ── Controle da conversa (tabela chat_conversations) ──────

    /** Devolve o id da conversa dona do token, ou null. */
    private function buscarConversa(string $token): ?int
    {
        $stmt = $this->pdo->prepare('SELECT id FROM chat_conversations WHERE token_hash = :hash LIMIT 1');
        $stmt->execute([':hash' => hash('sha256', $token)]);
        $id = $stmt->fetchColumn();

        return $id !== false ? (int) $id : null;
    }

    /**
     * Cria uma conversa. Só o hash do token vai para o banco.
     * @return array{0: int, 1: string} [id, token]
     */
    private function criarConversa(): array
    {
        $token = bin2hex(random_bytes(32));
        $this->pdo->prepare(
            "INSERT INTO chat_conversations (token_hash, status, origem) VALUES (:hash, 'ativa', 'web')"
        )->execute([':hash' => hash('sha256', $token)]);

        return [(int) $this->pdo->lastInsertId(), $token];
    }
}
