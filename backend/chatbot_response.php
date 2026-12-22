<?php
/**
 * backend/chatbot_response.php
 *
 * Endpoint HTTP do chatbot. Recebe POST JSON { mensagem, token, opcionais }
 * e devolve a resposta. Aqui só cuidamos de HTTP — toda a regra está no ChatService.
 */
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/chat_helpers.php';
require_once __DIR__ . '/ChatService.php';

use Core\Limite;

iniciarEndpoint('POST');

$body = lerJson();
if ($body === null) {
    responder(formatarErro('JSON inválido.'), 400);
}

$mensagem = is_string($body['mensagem'] ?? null) ? trim($body['mensagem']) : '';
$token    = is_string($body['token'] ?? null) ? $body['token'] : null;

// Só `true` explícito vale como permissão (LGPD): na dúvida, não grava nem usa IA.
$opcionais = ($body['opcionais'] ?? false) === true;

if (!Limite::permitir('chat', 40, 60)) {
    responder(formatarErro(
        'Limite de mensagens atingido.',
        'Você enviou muitas mensagens seguidas. Aguarde um minutinho e tente de novo. 🙏'
    ), 429);
}

try {
    $resultado = (new ChatService())->handleMessage($mensagem, $token, $opcionais);

    // Botões de ação rápida que o front renderiza embaixo da resposta.
    $resultado['botoes'] = ['Cardápio', 'Horários', 'Localização', 'Preços', 'Delivery', 'Pagamento'];

    responder($resultado);

} catch (\InvalidArgumentException $e) {
    // Erro "do usuário" (mensagem vazia/longa): o texto já é amigável.
    responder(formatarErro($e->getMessage(), $e->getMessage()), 422);

} catch (\Throwable $e) {
    // Erro inesperado (banco, IA, etc.): loga o detalhe e devolve genérico.
    error_log('[chatbot_response] ' . $e->getMessage()
        . ' @ ' . basename($e->getFile()) . ':' . $e->getLine());
    responder(formatarErro('Erro interno no servidor.'), 500);
}
