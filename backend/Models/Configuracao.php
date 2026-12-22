<?php
/**
 * backend/Models/Configuracao.php
 * Ajustes que a loja muda pelo painel (chave → valor).
 */

namespace Models;

use Core\Model;

class Configuracao extends Model
{
    protected string $table = 'configuracoes';

    public function ler(string $chave): ?string
    {
        $stmt = $this->db->prepare("SELECT valor FROM {$this->table} WHERE chave = :chave");
        $stmt->execute([':chave' => $chave]);
        $valor = $stmt->fetchColumn();

        return $valor !== false ? $valor : null;
    }

    public function gravar(string $chave, ?string $valor): void
    {
        $this->db->prepare(
            "INSERT INTO {$this->table} (chave, valor) VALUES (:chave, :valor)
             ON DUPLICATE KEY UPDATE valor = VALUES(valor)"
        )->execute([':chave' => $chave, ':valor' => $valor]);
    }
}
