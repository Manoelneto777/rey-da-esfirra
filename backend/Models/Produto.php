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

    /** Categorias, na ordem do cardápio. São as mesmas dos filtros do index.html. */
    public const CATEGORIAS   = ['Tradicionais', 'Especiais', 'Premium', 'Doces', 'Combos', 'Bebidas'];
    public const PRECO_MAXIMO = 9999.99;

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
            "SELECT id, nome, descricao, categoria, preco, imagem, disponivel FROM {$this->table} ORDER BY nome, id"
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

    /**
     * Confere os dados do formulário do painel.
     *
     * @param  int|null $id Produto em edição, ou null se for novo
     * @return array{0: array, 1: array} [dados prontos para salvar, erros por campo]
     */
    public function validar(array $entrada, ?int $id): array
    {
        $texto = static fn(string $campo): string =>
            is_string($entrada[$campo] ?? null) ? trim(preg_replace('/\s+/u', ' ', $entrada[$campo])) : '';
        $preco = $entrada['preco'] ?? null;
        $dados = ['nome' => $texto('nome'), 'descricao' => $texto('descricao'), 'categoria' => $texto('categoria')];
        $erros = [];

        if (mb_strlen($dados['nome']) < 2 || mb_strlen($dados['nome']) > 120) {
            $erros['nome'] = 'Informe um nome de 2 a 120 caracteres.';
        } elseif ($this->nomeRepetido($dados['nome'], $id)) {
            $erros['nome'] = 'Já existe um item com este nome.';
        }
        if (mb_strlen($dados['descricao']) > 300) {
            $erros['descricao'] = 'Use até 300 caracteres.';
        }
        if (!in_array($dados['categoria'], self::CATEGORIAS, true)) {
            $erros['categoria'] = 'Escolha a categoria.';
        }
        if ((!is_int($preco) && !is_float($preco)) || $preco < 0.01 || $preco > self::PRECO_MAXIMO) {
            $erros['preco'] = 'Informe um preço válido, como 7,50.';
        } else {
            $dados['preco'] = round($preco, 2);
        }

        return [$dados, $erros];
    }

    /** Quem só muda o preço não é barrado por uma repetição que já existia. */
    private function nomeRepetido(string $nome, ?int $id): bool
    {
        if ($id !== null && ($this->findById($id)['nome'] ?? null) === $nome) {
            return false;
        }
        $stmt = $this->db->prepare("SELECT 1 FROM {$this->table} WHERE nome = :nome AND id <> :id LIMIT 1");
        $stmt->execute([':nome' => $nome, ':id' => $id ?? 0]);

        return $stmt->fetchColumn() !== false;
    }

    public function jaFoiPedido(int $id): bool
    {
        $stmt = $this->db->prepare('SELECT 1 FROM pedido_itens WHERE produto_id = :id LIMIT 1');
        $stmt->execute([':id' => $id]);

        return $stmt->fetchColumn() !== false;
    }
}
