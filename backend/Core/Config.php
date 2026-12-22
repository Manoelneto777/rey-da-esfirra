<?php
/**
 * backend/Core/Config.php
 * Configurações do sistema.
 *
 * Este arquivo é versionado e NÃO deve conter senhas nem chaves. O que muda
 * de um ambiente para outro fica em Config.local.php (ignorado pelo Git);
 * use Config.local.example.php como modelo.
 */

namespace Core;

final class Config
{
    /** Valores padrão: servem para o XAMPP e são seguros em produção. */
    private const PADRAO = [
        // Banco de dados
        'DB_HOST'    => 'localhost',
        'DB_PORT'    => '3306',
        'DB_NAME'    => 'reydaesfirra_chatbot',
        'DB_USER'    => 'root',
        'DB_PASS'    => '',
        'DB_CHARSET' => 'utf8mb4',

        // OpenRouter (IA). Sem chave, o chatbot usa só as respostas manuais.
        'OPENROUTER_API_KEY' => '',
        'OPENROUTER_API_URL' => 'https://openrouter.ai/api/v1/chat/completions',
        'OPENROUTER_MODEL'   => 'openrouter/free',

        // Chatbot
        'CHATBOT_USE_AI'     => true,
        'CHATBOT_MAX_TOKENS' => 500,
        'CHATBOT_TIMEOUT'    => 12, // segundos, somando as duas tentativas
        'CHATBOT_HISTORICO'  => 8,  // mensagens anteriores enviadas à IA

        // Painel da loja: gere com ferramentas/gerar_senha.php. Vazio = painel desligado.
        'PAINEL_SENHA_HASH' => '',

        // Aplicação
        'APP_DEBUG'      => false,
        'IGNORAR_HORARIO' => false, // true aceita pedidos com a loja fechada (só para testes)
        'ORIGEM_EXTERNA' => '', // domínio liberado por CORS; vazio = só o próprio site
    ];

    private static ?array $valores = null;

    public static function get(string $chave): mixed
    {
        if (self::$valores === null) {
            $local = __DIR__ . '/Config.local.php';
            self::$valores = array_merge(self::PADRAO, is_file($local) ? (array) require $local : []);
        }

        if (!array_key_exists($chave, self::$valores)) {
            throw new \InvalidArgumentException("Configuração desconhecida: {$chave}");
        }

        return self::$valores[$chave];
    }
}
