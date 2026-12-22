<?php
/**
 * backend/Models/Produto.php
 * Model da tabela produtos.
 */

namespace Models;

use Core\Model;
use PDO;

class Produto extends Model
{
    protected string $table = 'produtos';

    /**
     * Retorna produtos disponiveis, com filtro opcional de categoria.
     *
     * @param  string $categoria '' para todos
     * @return array
     */
    public function listarDisponiveis(string $categoria = ''): array
    {
        if ($categoria !== '' && $categoria !== 'Todos') {
            $stmt = $this->db->prepare(
                "SELECT * FROM {$this->table}
                  WHERE disponivel = 1
                    AND categoria  = :cat
                  ORDER BY nome ASC"
            );
            $stmt->execute([':cat' => $categoria]);
        } else {
            $stmt = $this->db->prepare(
                "SELECT * FROM {$this->table}
                  WHERE disponivel = 1
                  ORDER BY 
                  CASE categoria
                  WHEN 'Tradicionais' THEN 1
                  WHEN 'Especiais' THEN 2
                  WHEN 'Premium' THEN 3
                  WHEN 'Doces' THEN 4
                  WHEN 'Combos' THEN 5
                  WHEN 'Combos da Galera' THEN 5
                  WHEN 'Bebidas' THEN 6
                  ELSE 99
                END,
                nome ASC"
            );
            $stmt->execute();
        }

        return $stmt->fetchAll();
    }

    /** Cardápio completo, incluindo os itens esgotados. */
    public function listarParaPainel(): array
    {
        $produtos = $this->db->query(
            "SELECT id, nome, descricao, categoria, preco, disponivel FROM {$this->table} ORDER BY categoria, nome, id"
        )->fetchAll();

        return array_map(static fn(array $p): array => [
            'preco'      => (float) $p['preco'],
            'disponivel' => (int) $p['disponivel'] === 1,
        ] + $p, $produtos);
    }

    /** @return bool false se o produto não existir */
    public function definirDisponivel(int $id, bool $disponivel): bool
    {
        if ($this->findById($id) === null) {
            return false;
        }
        $this->update($id, ['disponivel' => (int) $disponivel]);

        return true;
    }
}
