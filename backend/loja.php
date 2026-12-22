<?php
/**
 * backend/loja.php
 * GET /backend/loja.php — diz se a loja aceita pedidos agora.
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

use Core\Loja;

iniciarEndpoint('GET');

responder([
    'sucesso' => true,
    'aberta'  => Loja::aceitaPedidos(),
    'texto'   => Loja::status()['texto'],
]);
