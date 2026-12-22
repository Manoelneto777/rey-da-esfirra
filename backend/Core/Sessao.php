<?php
/**
 * backend/Core/Sessao.php
 * Acesso ao painel da loja: uma senha única, guardada só como hash em
 * Config.local.php (PAINEL_SENHA_HASH).
 */

namespace Core;

final class Sessao
{
    private const NOME    = 'rey_painel';
    private const DURACAO = 14 * 3600; // um expediente; depois pede a senha de novo

    public static function configurada(): bool
    {
        return Config::get('PAINEL_SENHA_HASH') !== '';
    }

    public static function entrar(string $senha): bool
    {
        if (!self::configurada() || !password_verify($senha, Config::get('PAINEL_SENHA_HASH'))) {
            return false;
        }

        self::abrir();
        session_regenerate_id(true); // impede reaproveitar um id conhecido antes do login
        $_SESSION = ['desde' => time(), 'senha' => self::marcaDaSenha()];
        session_write_close();

        return true;
    }

    public static function logada(): bool
    {
        if (!self::configurada() || empty($_COOKIE[self::NOME])) {
            return false;
        }

        self::abrir();
        $valida = isset($_SESSION['desde'], $_SESSION['senha'])
            && time() - $_SESSION['desde'] < self::DURACAO
            && hash_equals(self::marcaDaSenha(), $_SESSION['senha']);
        session_write_close(); // libera as outras requisições do painel

        return $valida;
    }

    public static function sair(): void
    {
        if (empty($_COOKIE[self::NOME])) {
            return;
        }
        self::abrir();
        $_SESSION = [];
        session_destroy();
        setcookie(self::NOME, '', ['expires' => 1] + self::cookie());
    }

    /** Muda quando a senha é trocada, o que encerra as sessões antigas. */
    private static function marcaDaSenha(): string
    {
        return hash('sha256', Config::get('PAINEL_SENHA_HASH'));
    }

    private static function abrir(): void
    {
        ini_set('session.use_strict_mode', '1');
        ini_set('session.gc_maxlifetime', (string) self::DURACAO);
        session_name(self::NOME);
        session_set_cookie_params(['lifetime' => 0] + self::cookie());
        session_start();
    }

    private static function cookie(): array
    {
        return [
            'path'     => '/',
            'secure'   => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'httponly' => true,
            'samesite' => 'Strict',
        ];
    }
}
