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
 * As funções (detectarIntencao, chamarOpenRouter...) vêm de chat_helpers.php.
 */

use Core\Config;
use Core\Connect;
use Models\ChatMessage;
use Models\ChatbotOption;
use Models\Produto;

class ChatService
{
    private const MAX_CARACTERES = 1000;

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
     * @return array { sucesso, token, texto, tipo }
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
                'texto'   => $this->respostaPronta($mensagem) ?? respostaSemPermissao(),
                'tipo'    => 'bot',
            ];
        }

        $conversationId = $token !== null ? $this->buscarConversa($token) : null;
        if ($conversationId === null) {
            [$conversationId, $token] = $this->criarConversa();
        }

        // O histórico é lido antes de salvar a mensagem atual, que vai à parte.
        $historico = $this->mensagens->ultimas($conversationId, (int) Config::get('CHATBOT_HISTORICO'));
        $this->mensagens->salvar($conversationId, $mensagem, 'user');

        [$texto, $tipo] = $this->gerarResposta($mensagem, $historico);

        $this->mensagens->salvar($conversationId, $texto, $tipo);

        return [
            'sucesso' => true,
            'token'   => $token, // o front guarda e reenvia
            'texto'   => $texto,
            'tipo'    => $tipo,  // 'bot' (manual) ou 'ai'
        ];
    }

    /**
     * Ordem de prioridade: MANUAL → IA → padrão.
     * @return array{0: string, 1: string} [texto, tipo]
     */
    private function gerarResposta(string $mensagem, array $historico): array
    {
        $texto = $this->respostaPronta($mensagem);
        if ($texto !== null) {
            return [$texto, 'bot'];
        }

        if (Config::get('CHATBOT_USE_AI')) {
            $prompt  = montarPromptSistema((new Produto())->listarDisponiveis());
            $textoIA = chamarOpenRouter($prompt, $historico, $mensagem);
            if ($textoIA !== null && trim($textoIA) !== '') {
                return [trim($textoIA), 'ai'];
            }
        }

        return [respostaPadraoTexto(), 'bot'];
    }

    /** Resposta manual para a mensagem, ou null se nenhuma intenção casar. */
    private function respostaPronta(string $mensagem): ?string
    {
        $intencao = detectarIntencao(mb_strtolower($mensagem, 'UTF-8'));

        return $intencao !== null ? $this->respostaManual($intencao) : null;
    }

    /**
     * Preços e taxas são montados a partir do banco e das regras do pedido,
     * para nunca divergirem do cardápio. Os demais textos podem ser editados
     * em chatbot_options; se a linha faltar, usamos o texto embutido.
     */
    private function respostaManual(string $intencao): ?string
    {
        return match ($intencao) {
            'cardapio' => respostaCardapio((new Produto())->listarDisponiveis()),
            'precos'   => respostaPrecos((new Produto())->listarDisponiveis()),
            'delivery' => respostaDelivery(),
            default    => $this->opcoes->buscarPorIntencao($intencao)
                       ?? respostaManualFallback($intencao),
        };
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
