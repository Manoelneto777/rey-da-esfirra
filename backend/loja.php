<?php
/**
 * backend/loja.php
 * GET /backend/loja.php — diz se a loja aceita pedidos agora e a taxa por bairro.
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use Core\Loja;
use Models\Pedido;

iniciarEndpoint('GET');

try {
    responder(['sucesso' => true, 'bairros' => Pedido::BAIRROS] + Loja::situacao());
} catch (\Throwable $e) {
    error_log('[loja] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro ao consultar a loja.'], 500);
}
