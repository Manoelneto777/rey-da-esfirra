<?php
/**
 * backend/loja.php
 * GET /backend/loja.php — diz se a loja aceita pedidos agora.
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use Core\Loja;

iniciarEndpoint('GET');

try {
    responder(['sucesso' => true] + Loja::situacao());
} catch (\Throwable $e) {
    error_log('[loja] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro ao consultar a loja.'], 500);
}
