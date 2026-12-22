<?php
/**
 * backend/bootstrap.php
 * Preparação comum dos endpoints: autoload, cabeçalhos e respostas JSON.
 */
declare(strict_types=1);

use Core\Config;
use Core\Loja;

// Core\Config => backend/Core/Config.php
spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/' . str_replace('\\', '/', $class) . '.php';
    if (is_file($file)) {
        require_once $file;
    }
});

// Horários da loja e datas gravadas seguem o fuso da Bahia em qualquer servidor.
date_default_timezone_set(Loja::FUSO);

// Erros vão para o log: na tela, quebrariam o JSON e exporiam detalhes.
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

/** Envia JSON e encerra. */
function responder(array $dados, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

/** Aplica cabeçalhos, responde ao preflight e recusa outros métodos. */
function iniciarEndpoint(string $metodo): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');

    $origem = Config::get('ORIGEM_EXTERNA');
    if ($origem !== '') {
        header("Access-Control-Allow-Origin: {$origem}");
        header("Access-Control-Allow-Methods: {$metodo}, OPTIONS");
        header('Access-Control-Allow-Headers: Content-Type');
        header('Vary: Origin');
    }

    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
    if ($_SERVER['REQUEST_METHOD'] !== $metodo) {
        header("Allow: {$metodo}, OPTIONS");
        responder(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
    }
}

/** Lê o corpo JSON da requisição; null se for inválido. */
function lerJson(): ?array
{
    $corpo = json_decode((string) file_get_contents('php://input'), true);

    return is_array($corpo) ? $corpo : null;
}
