<?php
/**
 * backend/produtos.php
 * GET /backend/produtos.php?categoria=Tradicionais
 * Retorna lista de produtos em JSON.
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use Models\Produto;

iniciarEndpoint('GET');

try {
    $categoria = $_GET['categoria'] ?? '';
    $produtos  = (new Produto())->listarDisponiveis(is_string($categoria) ? trim($categoria) : '');

    foreach ($produtos as &$p) {
        $p['preco'] = (float) $p['preco'];
    }
    unset($p);

    responder(['sucesso' => true, 'data' => $produtos]);

} catch (\Throwable $e) {
    error_log('[produtos] ' . $e->getMessage());
    responder(['sucesso' => false, 'erro' => 'Erro ao buscar produtos.'], 500);
}
