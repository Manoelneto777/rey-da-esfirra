<?php
/**
 * backend/Core/Limite.php
 * Limite de requisições por IP, em janelas fixas de tempo.
 *
 * O IP é guardado apenas como hash. Os tetos são folgados porque operadoras
 * de celular colocam muitos clientes atrás do mesmo IP.
 */

namespace Core;

final class Limite
{
    /**
     * Registra a requisição e informa se ela ainda cabe no limite.
     *
     * @param bool $seFalhar Resposta se o banco falhar: true não atrapalha o
     *                       cliente; use false onde o limite é proteção (login).
     */
    public static function permitir(string $acao, int $maximo, int $janelaSegundos, bool $seFalhar = true): bool
    {
        $chave  = hash('sha256', $acao . '|' . ($_SERVER['REMOTE_ADDR'] ?? ''));
        $janela = intdiv(time(), $janelaSegundos) * $janelaSegundos;

        try {
            $db = Connect::getInstance();
            $db->prepare(
                'INSERT INTO limites_uso (chave, janela, total) VALUES (:chave, :janela, 1)
                 ON DUPLICATE KEY UPDATE total = total + 1'
            )->execute([':chave' => $chave, ':janela' => $janela]);

            $stmt = $db->prepare('SELECT total FROM limites_uso WHERE chave = :chave AND janela = :janela');
            $stmt->execute([':chave' => $chave, ':janela' => $janela]);
            $total = (int) $stmt->fetchColumn();

            // Limpeza ocasional das janelas antigas.
            if (random_int(1, 100) === 1) {
                $db->prepare('DELETE FROM limites_uso WHERE janela < :corte')
                   ->execute([':corte' => time() - 86400]);
            }

            return $total <= $maximo;
        } catch (\Throwable $e) {
            error_log('[limite] ' . $e->getMessage());
            return $seFalhar;
        }
    }
}
