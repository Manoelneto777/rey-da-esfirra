<?php
/**
 * backend/pedidos.php
 * POST /backend/pedidos.php — salva pedido + itens no banco.
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │ MUDANÇA DE SEGURANÇA                                         │
 * │ Antes confiávamos no preço e no total enviados pelo cliente. │
 * │ Isso permite fraude (mandar total = R$ 0,01).                │
 * │ Agora o servidor IGNORA o preço do cliente e RECALCULA tudo  │
 * │ buscando o preço real de cada produto no banco.              │
 * └─────────────────────────────────────────────────────────────┘
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['sucesso' => false, 'erro' => 'Método não permitido.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Autoload simples para as classes Models\*.
spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/' . str_replace('\\', '/', $class) . '.php';
    if (file_exists($file)) require_once $file;
});

use Models\Pedido;
use Models\Produto;

$body = json_decode(file_get_contents('php://input'), true);
if (!is_array($body)) {
    http_response_code(400);
    echo json_encode(['sucesso' => false, 'erro' => 'JSON inválido.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// ── Dados do cliente ──────────────────────────────────────────
// Só aceita texto: array/objeto no lugar de string vira campo vazio.
$texto = static fn(string $campo): string =>
    is_scalar($body[$campo] ?? null) ? trim((string) $body[$campo]) : '';

$nome     = $texto('nome_cliente');
$telefone = $texto('telefone');
$endereco = $texto('endereco');
$obs      = $texto('observacoes');
$itens    = $body['itens'] ?? [];   // [{ produto_id, quantidade }, ...]

// ── Validação dos campos ──────────────────────────────────────
// Os limites de tamanho seguem as colunas da tabela `pedidos`.
$erros = [];
if ($nome === '')                    $erros[] = 'Nome obrigatório.';
elseif (mb_strlen($nome) > 120)      $erros[] = 'Nome muito longo.';
if ($telefone === '')                $erros[] = 'Telefone obrigatório.';
elseif (strlen($telefone) > 20 || !in_array(strlen(preg_replace('/\D/', '', $telefone)), [10, 11], true))
                                     $erros[] = 'Telefone inválido.';
if ($endereco === '')                $erros[] = 'Endereço obrigatório.';
elseif (mb_strlen($endereco) > 255)  $erros[] = 'Endereço muito longo.';
if (mb_strlen($obs) > 1000)          $erros[] = 'Observações muito longas (máx. 1000 caracteres).';

if (!is_array($itens) || !$itens) {
    $erros[] = 'Pedido sem itens.';
} elseif (count($itens) > Pedido::MAX_ITENS) {
    $erros[] = 'Pedido com itens demais.';
} else {
    foreach ($itens as $item) {
        $qtd = is_array($item) ? filter_var($item['quantidade'] ?? null, FILTER_VALIDATE_INT) : false;
        if ($qtd === false || $qtd < 1 || $qtd > Pedido::MAX_QUANTIDADE) {
            $erros[] = 'Quantidade inválida (de 1 a ' . Pedido::MAX_QUANTIDADE . ' por item).';
            break;
        }
    }
}

if ($erros) {
    http_response_code(422);
    echo json_encode(['sucesso' => false, 'erros' => $erros], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $produtoModel = new Produto();

    // ── Recalcula preço e total no SERVIDOR ───────────────────
    // Para cada item, buscamos o produto real no banco e usamos o
    // preço DELE — nunca o preço que veio do navegador.
    $itensValidados = [];
    $subtotal       = 0.0;

    foreach ($itens as $item) {
        $produtoId  = (int) ($item['produto_id'] ?? 0);
        $quantidade = (int) $item['quantidade']; // já validada acima

        $produto = $produtoModel->findById($produtoId);

        // Produto inexistente ou indisponível → recusa o pedido inteiro.
        if (!$produto || (int) $produto['disponivel'] !== 1) {
            http_response_code(422);
            echo json_encode([
                'sucesso' => false,
                'erro'    => "Produto #{$produtoId} indisponível.",
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $precoReal = (float) $produto['preco'];
        $subtotal += $precoReal * $quantidade;

        $itensValidados[] = [
            'produto_id' => $produtoId,
            'nome'       => $produto['nome'],
            'quantidade' => $quantidade,
            'preco'      => $precoReal, // preço de verdade, vindo do banco
        ];
    }

    // ── Pedido mínimo e taxa de entrega ───────────────────────
    $subtotal = round($subtotal, 2);
    if ($subtotal < Pedido::PEDIDO_MINIMO) {
        http_response_code(422);
        echo json_encode([
            'sucesso' => false,
            'erro'    => 'O pedido mínimo é de R$ ' . number_format(Pedido::PEDIDO_MINIMO, 2, ',', '.') . '.',
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $taxa  = Pedido::taxaEntrega($subtotal);
    $total = round($subtotal + $taxa, 2);

    // ── Persiste pedido + itens em transação atômica ──────────
    $pedidoModel = new Pedido();
    $pedidoId = $pedidoModel->salvarComItens(
        [
            'nome_cliente' => $nome,
            'telefone'     => $telefone,
            'endereco'     => $endereco,
            'observacoes'  => $obs,
            'total'        => $total, // subtotal + taxa, calculado pelo servidor
        ],
        $itensValidados
    );

    http_response_code(201);
    echo json_encode([
        'sucesso'   => true,
        'pedido_id' => $pedidoId,
        'subtotal'  => $subtotal,
        'taxa'      => $taxa,
        'total'     => $total,
        'itens'     => $itensValidados,
        'mensagem'  => "Pedido #{$pedidoId} recebido com sucesso!",
    ], JSON_UNESCAPED_UNICODE);

} catch (\Throwable $e) {
    http_response_code(500);
    error_log('[pedidos] ' . $e->getMessage());
    echo json_encode(['sucesso' => false, 'erro' => 'Erro ao salvar pedido.'], JSON_UNESCAPED_UNICODE);
}
