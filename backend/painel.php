<?php
/**
 * backend/painel.php
 * API do painel da loja. Sempre POST JSON: { acao, ... }.
 *
 *   sessao                       situação do acesso
 *   entrar  { senha }            sair
 *   resumo                       pedidos do dia e situação da loja
 *   status  { id, de, para }     muda a etapa de um pedido
 *   produtos                     cardápio completo
 *   produto { id, disponivel }   marca item como disponível ou esgotado
 *   salvar_produto { id?, nome, descricao, categoria, preco, foto? }
 *                                cria (sem id) ou edita; foto = { grande, pequena }
 *   excluir_produto { id }       só para itens que nunca foram pedidos
 *   pausar  { por }              30, 60 (minutos) ou "hoje"
 *   retomar
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use Core\Foto;
use Core\Limite;
use Core\Loja;
use Core\Sessao;
use Models\Configuracao;
use Models\Pedido;
use Models\Produto;

iniciarEndpoint('POST');

// Um site externo não consegue mandar JSON sem passar pelo CORS. Junto com o
// cookie SameSite=Strict, isso impede ações forjadas em nome da loja (CSRF).
if (!str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
    responder(['sucesso' => false, 'erro' => 'Formato inválido.'], 415);
}
$body = lerJson();
$acao = $body['acao'] ?? null;
if (!is_string($acao)) {
    responder(['sucesso' => false, 'erro' => 'Ação ausente.'], 400);
}

$situacaoDaLoja = static function (): array {
    $ate = Loja::pausadoAte();
    return Loja::situacao() + ['pausada' => $ate !== null];
};

try {
    // ── Sem login ─────────────────────────────────────────────
    if ($acao === 'sessao') {
        responder(['sucesso' => true, 'logada' => Sessao::logada(), 'configurada' => Sessao::configurada()]);
    }
    if ($acao === 'entrar') {
        if (!Limite::permitir('painel', 8, 900, false)) {
            responder(['sucesso' => false, 'erro' => 'Muitas tentativas. Aguarde 15 minutos.'], 429);
        }
        $senha = $body['senha'] ?? null;
        if (!is_string($senha) || !Sessao::entrar($senha)) {
            responder(['sucesso' => false, 'erro' => 'Senha incorreta.'], 403);
        }
        responder(['sucesso' => true]);
    }

    // ── Daqui em diante, só com login ─────────────────────────
    if (!Sessao::logada()) {
        responder(['sucesso' => false, 'erro' => 'Entre novamente.'], 401);
    }

    $id = filter_var($body['id'] ?? null, FILTER_VALIDATE_INT) ?: 0;

    switch ($acao) {
        case 'sair':
            Sessao::sair();
            responder(['sucesso' => true]);

        case 'resumo':
            responder(['sucesso' => true, 'loja' => $situacaoDaLoja(), 'pedidos' => (new Pedido())->listarParaPainel()]);

        case 'status':
            $de   = $body['de'] ?? null;
            $para = $body['para'] ?? null;
            if (!is_string($de) || !is_string($para) || !in_array($para, Pedido::ETAPAS[$de] ?? [], true)) {
                responder(['sucesso' => false, 'erro' => 'Mudança de etapa inválida.'], 422);
            }
            if (!(new Pedido())->mudarStatus($id, $de, $para)) {
                responder(['sucesso' => false, 'erro' => 'Este pedido já foi alterado em outro aparelho.'], 409);
            }
            responder(['sucesso' => true]);

        case 'produtos':
            responder(['sucesso' => true, 'produtos' => (new Produto())->listarParaPainel(), 'categorias' => Produto::CATEGORIAS]);

        case 'produto':
            $disponivel = $body['disponivel'] ?? null;
            if (!is_bool($disponivel) || !(new Produto())->definirDisponivel($id, $disponivel)) {
                responder(['sucesso' => false, 'erro' => 'Produto não encontrado.'], 422);
            }
            responder(['sucesso' => true]);

        case 'salvar_produto':
            $modelo = new Produto();
            $novo   = !isset($body['id']);
            $atual  = $novo ? null : $modelo->findById($id);
            if (!$novo && $atual === null) {
                responder(['sucesso' => false, 'erro' => 'Produto não encontrado.'], 404);
            }

            [$dados, $erros] = $modelo->validar($body, $novo ? null : $id);
            if ($novo && empty($body['foto'])) {
                $erros['foto'] = 'Escolha uma foto.';
            }
            if ($erros) {
                responder(['sucesso' => false, 'erro' => 'Confira os campos destacados.', 'campos' => $erros], 422);
            }

            if (!empty($body['foto'])) {
                try {
                    $dados['imagem'] = Foto::salvar($body['foto']);
                } catch (\InvalidArgumentException $e) {
                    responder(['sucesso' => false, 'erro' => $e->getMessage(), 'campos' => ['foto' => $e->getMessage()]], 422);
                }
            }
            try {
                $modelo->save($novo ? $dados : ['id' => $id] + $dados);
            } catch (\Throwable $e) {
                Foto::apagar($dados['imagem'] ?? null); // não deixa foto sem produto
                throw $e;
            }
            if (isset($dados['imagem'])) {
                Foto::apagar($atual['imagem'] ?? null);
            }
            responder(['sucesso' => true]);

        case 'excluir_produto':
            $modelo = new Produto();
            $atual  = $modelo->findById($id);
            if ($atual === null) {
                responder(['sucesso' => false, 'erro' => 'Produto não encontrado.'], 404);
            }
            if ($modelo->jaFoiPedido($id)) {
                responder(['sucesso' => false, 'erro' => 'Este item já teve pedidos e faz parte do histórico. Marque como esgotado.'], 409);
            }
            $modelo->delete($id); // a chave estrangeira barra se um pedido chegar agora
            Foto::apagar($atual['imagem']);
            responder(['sucesso' => true]);

        case 'pausar':
            $ate = match ($body['por'] ?? null) {
                30      => new DateTimeImmutable('+30 minutes'),
                60      => new DateTimeImmutable('+60 minutes'),
                'hoje'  => new DateTimeImmutable('tomorrow'),
                default => null,
            };
            if ($ate === null) {
                responder(['sucesso' => false, 'erro' => 'Tempo de pausa inválido.'], 422);
            }
            (new Configuracao())->gravar(Loja::CHAVE_PAUSA, $ate->format(DATE_ATOM));
            responder(['sucesso' => true, 'loja' => $situacaoDaLoja()]);

        case 'retomar':
            (new Configuracao())->gravar(Loja::CHAVE_PAUSA, null);
            responder(['sucesso' => true, 'loja' => $situacaoDaLoja()]);

        default:
            responder(['sucesso' => false, 'erro' => 'Ação desconhecida.'], 400);
    }
} catch (\Throwable $e) {
    error_log('[painel] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro interno. Tente de novo.'], 500);
}
