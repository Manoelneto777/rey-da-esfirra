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

require_once __DIR__ . '/bootstrap.php';

use Core\Limite;
use Core\Loja;
use Models\Pedido;
use Models\Produto;

iniciarEndpoint('POST');

$body = lerJson();
if ($body === null) {
    responder(['sucesso' => false, 'erro' => 'JSON inválido.'], 400);
}

// ── Reenvio do mesmo pedido ───────────────────────────────────
// O navegador manda a mesma chave ao tentar de novo (ex.: a internet caiu
// antes da resposta). Se o pedido já foi gravado, devolvemos ele mesmo.
$chave = $body['chave_envio'] ?? null;
if (!is_string($chave) || !preg_match('/^[a-f0-9]{32}$/', $chave)) {
    responder(['sucesso' => false, 'erro' => 'Atualize a página e tente de novo.'], 400);
}
$responderExistente = static function () use ($chave): void {
    $existente = (new Pedido())->resumoPorChave($chave);
    if ($existente !== null) {
        responder(['sucesso' => true] + $existente);
    }
};

if (!Limite::permitir('pedido', 30, 600)) {
    responder(['sucesso' => false, 'erro' => 'Muitos pedidos seguidos. Aguarde alguns minutos ou chame no WhatsApp.'], 429);
}

// ── Dados do cliente ──────────────────────────────────────────
// Só aceita texto: array/objeto no lugar de string vira campo vazio.
$texto = static fn(string $campo): string =>
    is_scalar($body[$campo] ?? null) ? trim((string) $body[$campo]) : '';

$nome     = $texto('nome_cliente');
$telefone = $texto('telefone');
$endereco = $texto('endereco');
$bairro   = $texto('bairro');
$obs      = $texto('observacoes');
$forma    = $texto('forma_pagamento');
$troco    = $body['troco_para'] ?? null; // número, só para dinheiro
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
if (!isset(Pedido::BAIRROS[$bairro])) $erros[] = 'Escolha um dos bairros atendidos.';
if (mb_strlen($obs) > 1000)          $erros[] = 'Observações muito longas (máx. 1000 caracteres).';

if (!isset(Pedido::PAGAMENTOS[$forma])) $erros[] = 'Escolha a forma de pagamento.';
if ($forma !== 'dinheiro') {
    $troco = null;
} elseif ($troco !== null && (!is_int($troco) && !is_float($troco) || $troco <= 0 || $troco > Pedido::TROCO_MAXIMO)) {
    $erros[] = 'Valor para troco inválido.';
}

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

try {
    $responderExistente();
    $loja = Loja::situacao();
} catch (\Throwable $e) {
    error_log('[pedidos] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro ao salvar pedido.'], 500);
}

if (!$loja['aberta']) {
    responder(['sucesso' => false, 'codigo' => 'loja_fechada', 'erro' => $loja['texto']], 409);
}
if ($erros) {
    responder(['sucesso' => false, 'erros' => $erros], 422);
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
            responder([
                'sucesso' => false,
                'erro'    => ($produto ? "{$produto['nome']} está em falta no momento." : 'Um item saiu do cardápio.')
                           . ' Remova do carrinho para continuar.',
            ], 422);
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
        responder([
            'sucesso' => false,
            'erro'    => 'O pedido mínimo é de ' . Loja::brl(Pedido::PEDIDO_MINIMO) . '.',
        ], 422);
    }
    $taxa  = Pedido::taxaEntrega($subtotal, $bairro);
    $total = round($subtotal + $taxa, 2);

    // Um preço pode mudar no painel com o carrinho aberto: ninguém confirma um
    // valor diferente do que viu na tela.
    $visto = $body['total_visto'] ?? null;
    if ((is_int($visto) || is_float($visto)) && abs($visto - $total) >= 0.01) {
        responder([
            'sucesso' => false,
            'codigo'  => 'total_mudou',
            'erro'    => 'Os preços foram atualizados e o total agora é ' . Loja::brl($total) . '. Confira e confirme de novo.',
        ], 409);
    }

    if ($troco !== null && $troco < $total) {
        responder([
            'sucesso' => false,
            'erro'    => 'O troco deve ser para um valor a partir do total do pedido (' . Loja::brl($total) . ').',
        ], 422);
    }

    // ── Persiste pedido + itens em transação atômica ──────────
    $pedidoModel = new Pedido();
    $pedidoId = $pedidoModel->salvarComItens(
        [
            'nome_cliente' => $nome,
            'telefone'     => $telefone,
            'endereco'     => $endereco,
            'bairro'       => $bairro,
            'observacoes'  => $obs,
            'total'        => $total, // subtotal + taxa, calculado pelo servidor
            'forma_pagamento' => $forma,
            'troco_para'   => $troco,
            'chave_envio'  => $chave,
        ],
        $itensValidados
    );

    responder([
        'sucesso'   => true,
        'pedido_id' => $pedidoId,
        'subtotal'  => $subtotal,
        'taxa'      => $taxa,
        'total'     => $total,
        'itens'     => $itensValidados,
        'bairro'    => $bairro,
        'forma_pagamento' => $forma,
        'troco_para' => $troco,
    ], 201);

} catch (\Throwable $e) {
    // Dois envios simultâneos: a chave única barrou o segundo; devolve o primeiro.
    try {
        $responderExistente();
    } catch (\Throwable) {
        // segue para o erro original
    }
    error_log('[pedidos] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro ao salvar pedido.'], 500);
}
