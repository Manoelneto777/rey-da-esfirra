<?php
/**
 * ferramentas/gerar_senha.php
 * Gera a linha com a senha do painel (em hash) para o Config.local.php.
 * Rode no terminal: php ferramentas/gerar_senha.php
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const MINIMO = 10;

echo "Nova senha do painel (mínimo de " . MINIMO . " caracteres; ela aparece na tela): ";
$senha = rtrim((string) fgets(STDIN), "\r\n");

// Acima de 72 bytes o bcrypt ignora o restante.
if (mb_strlen($senha) < MINIMO || strlen($senha) > 72) {
    fwrite(STDERR, "\nUse de " . MINIMO . " a 72 caracteres.\n");
    exit(1);
}

echo "\nCole esta linha em backend/Core/Config.local.php, dentro do return [ ... ]:\n\n";
echo "    'PAINEL_SENHA_HASH' => '" . password_hash($senha, PASSWORD_BCRYPT) . "',\n\n";
