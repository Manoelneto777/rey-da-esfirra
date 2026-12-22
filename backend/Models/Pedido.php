<?php
/**
 * backend/Models/Pedido.php
 * Model da tabela pedidos + pedido_itens.
 */

namespace Models;

use Core\Model;
use Core\Connect;
use PDO;

class Pedido extends Model
{
    protected string $table = 'pedidos';

    // Regras comerciais. O front espelha estes valores em cart.js (REGRAS),
    // mas quem decide é sempre o servidor.
    // Bairros atendidos e a taxa de cada um; fora deles o site não aceita pedidos.
    public const BAIRROS        = ['Capoeiruçu' => 5.00, 'Centro' => 8.00, 'Vilinha' => 8.00];
    public const FRETE_GRATIS   = 50.00; // subtotal a partir do qual não há taxa
    public const PEDIDO_MINIMO  = 25.00; // sobre o subtotal, sem a taxa
    public const MAX_QUANTIDADE = 99;    // por item
    public const MAX_ITENS      = 50;    // linhas diferentes no pedido
    public const TROCO_MAXIMO   = 1000.00; // maior valor aceito em "troco para"

    /** Formas de pagamento na entrega (mesmos valores do ENUM no banco). */
    public const PAGAMENTOS = ['pix' => 'Pix', 'cartao' => 'cartão', 'dinheiro' => 'dinheiro'];

    /** Etapas para onde cada status pode ir (inclui voltar uma etapa). */
    public const ETAPAS = [
        'novo'       => ['confirmado', 'cancelado'],
        'confirmado' => ['em_preparo', 'novo', 'cancelado'],
        'em_preparo' => ['saiu', 'confirmado', 'cancelado'],
        'saiu'       => ['entregue', 'em_preparo', 'cancelado'],
        'entregue'   => ['saiu'],
        'cancelado'  => ['novo'],
    ];

    /** "Pix, cartão ou dinheiro". */
    public static function textoPagamento(): string
    {
        $nomes  = array_values(self::PAGAMENTOS);
        $ultimo = array_pop($nomes);

        return implode(', ', $nomes) . ' ou ' . $ultimo;
    }

    /** Taxa de entrega para o subtotal e o bairro (que precisa existir em BAIRROS). */
    public static function taxaEntrega(float $subtotal, string $bairro): float
    {
        return $subtotal >= self::FRETE_GRATIS ? 0.0 : self::BAIRROS[$bairro];
    }

    /**
     * Salva pedido + itens em transacao atomica.
     *
     * @param  array $dados  Colunas de `pedidos`
     * @param  array $itens  [[produto_id, quantidade, preco], ...]
     * @return int   ID do pedido criado
     * @throws \RuntimeException em caso de falha
     */
    public function salvarComItens(array $dados, array $itens): int
    {
        $this->db->beginTransaction();

        try {
            // Insere o pedido
            $pedidoId = $this->save($dados);

            // Insere cada item
            $stmt = $this->db->prepare(
                "INSERT INTO pedido_itens (pedido_id, produto_id, quantidade, preco)
                 VALUES (:pedido_id, :produto_id, :quantidade, :preco)"
            );

            foreach ($itens as $item) {
                $stmt->execute([
                    ':pedido_id'  => $pedidoId,
                    ':produto_id' => (int)   $item['produto_id'],
                    ':quantidade' => (int)   $item['quantidade'],
                    ':preco'      => (float) $item['preco'],
                ]);
            }

            $this->db->commit();
            return $pedidoId;

        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw new \RuntimeException('Erro ao salvar pedido: ' . $e->getMessage(), 500, $e);
        }
    }

    /**
     * Pedido já gravado com esta chave de envio, no formato da resposta da API;
     * null se não existir. É o que evita duplicar quando o cliente reenvia.
     */
    public function resumoPorChave(string $chave): ?array
    {
        $stmt = $this->db->prepare("SELECT * FROM {$this->table} WHERE chave_envio = :chave LIMIT 1");
        $stmt->execute([':chave' => $chave]);
        $pedido = $stmt->fetch();
        if (!$pedido) {
            return null;
        }

        $stmt = $this->db->prepare(
            'SELECT i.produto_id, p.nome, i.quantidade, i.preco
               FROM pedido_itens i JOIN produtos p ON p.id = i.produto_id
              WHERE i.pedido_id = :id ORDER BY i.id'
        );
        $stmt->execute([':id' => $pedido['id']]);
        $itens = array_map(static fn(array $i): array => ['preco' => (float) $i['preco']] + $i, $stmt->fetchAll());

        $subtotal = round(array_sum(array_map(static fn(array $i): float => $i['preco'] * $i['quantidade'], $itens)), 2);
        $total    = (float) $pedido['total'];

        return [
            'pedido_id'       => (int) $pedido['id'],
            'subtotal'        => $subtotal,
            'taxa'            => round($total - $subtotal, 2),
            'total'           => $total,
            'itens'           => $itens,
            'bairro'          => $pedido['bairro'],
            'forma_pagamento' => $pedido['forma_pagamento'],
            'troco_para'      => $pedido['troco_para'] !== null ? (float) $pedido['troco_para'] : null,
        ];
    }

    /** Pedidos abertos (de qualquer dia) e os encerrados hoje, com os itens. */
    public function listarParaPainel(): array
    {
        $pedidos = $this->db->query(
            "SELECT id, nome_cliente, telefone, endereco, bairro, observacoes, total, forma_pagamento, troco_para, status,
                    UNIX_TIMESTAMP(criado_em) AS criado_em
               FROM {$this->table}
              WHERE status NOT IN ('entregue', 'cancelado') OR criado_em >= CURDATE()
              ORDER BY id"
        )->fetchAll();
        if (!$pedidos) {
            return [];
        }

        $ids   = implode(',', array_map('intval', array_column($pedidos, 'id')));
        $itens = $this->db->query(
            "SELECT i.pedido_id, p.nome, i.quantidade
               FROM pedido_itens i JOIN produtos p ON p.id = i.produto_id
              WHERE i.pedido_id IN ({$ids}) ORDER BY i.id"
        )->fetchAll();

        $porPedido = [];
        foreach ($itens as $i) {
            $porPedido[$i['pedido_id']][] = ['nome' => $i['nome'], 'quantidade' => (int) $i['quantidade']];
        }

        return array_map(static fn(array $p): array => [
            'total'      => (float) $p['total'],
            'troco_para' => $p['troco_para'] !== null ? (float) $p['troco_para'] : null,
            'itens'      => $porPedido[$p['id']] ?? [],
        ] + $p, $pedidos);
    }

    /**
     * Muda a etapa, se o pedido ainda estiver em `$de`. Isso evita que dois
     * aparelhos avancem o mesmo pedido duas vezes.
     */
    public function mudarStatus(int $id, string $de, string $para): bool
    {
        $stmt = $this->db->prepare("UPDATE {$this->table} SET status = :para WHERE id = :id AND status = :de");
        $stmt->execute([':para' => $para, ':id' => $id, ':de' => $de]);

        return $stmt->rowCount() === 1;
    }
}
