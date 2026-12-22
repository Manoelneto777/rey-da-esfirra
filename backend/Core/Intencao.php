<?php
/**
 * backend/Core/Intencao.php
 * Descobre o assunto da mensagem do cliente, sem banco e sem IA.
 */

namespace Core;

final class Intencao
{
    /**
     * Assuntos em ordem de prioridade: o primeiro que casar vence. Os mais
     * específicos vêm antes ("quanto custa a entrega" é entrega, não preço).
     *
     * Os termos são comparados com palavras inteiras, sem acento; o `*` no fim
     * aceita qualquer terminação ("entreg*" casa com entrega, entregam...).
     */
    private const ANTES_DO_PRODUTO = [
        'atendimento' => [
            'atendente', 'atendimento', 'humano', 'falar com alguem', 'falar com a loja', 'falar com voces',
            'reclam*', 'nao chegou', 'nao recebi', 'nao veio', 'veio errado', 'veio frio', 'atrasad*', 'atraso', 'demorando',
            'cade meu pedido', 'cade o meu pedido', 'onde esta meu pedido', 'onde esta o meu pedido', 'status do pedido',
            'acompanhar', 'cancelar', 'cancelamento', 'reembolso', 'estorno',
        ],
        'restricoes'  => [
            'vegetarian*', 'vegan*', 'gluten', 'lactose', 'alergi*', 'alergen*', 'intoleran*', 'sem carne', 'celiac*',
        ],
        'pagamento'   => [
            'pagamento', 'pagar', 'pago', 'pix', 'cartao', 'cartoes', 'credito', 'debito', 'dinheiro', 'troco', 'vale refeicao',
        ],
        'retirada'    => ['retirar', 'retirada', 'balcao', 'buscar', 'comer ai', 'comer no local'],
        'delivery'    => ['delivery', 'entreg*', 'taxa', 'frete', 'motoboy', 'bairro*', 'pedido minimo', 'valor minimo'],
        'horarios'    => ['horario*', 'aberto*', 'aberta*', 'abre', 'abrem', 'abriu', 'fecha', 'fecham', 'fechado*', 'fechou', 'funciona', 'funcionam', 'funcionamento', 'que horas'],
        'localizacao' => ['localizacao', 'localizad*', 'endereco', 'onde fica', 'onde ficam', 'onde voces', 'onde e a loja', 'como chegar', 'como chego', 'mapa'],
    ];

    private const DEPOIS_DO_PRODUTO = [
        'precos'        => ['preco*', 'valor', 'valores', 'quanto', 'custa', 'custam', 'barato', 'baratas'],
        'como_pedir'    => ['fazer um pedido', 'fazer pedido', 'fazer meu pedido', 'como peco', 'como pedir', 'quero pedir', 'pedir', 'encomend*', 'comprar', 'como compro'],
        'cardapio'      => ['cardapio', 'menu', 'sabor', 'sabores', 'o que tem', 'o que voces tem', 'o que vende*', 'opcoes'],
        'agradecimento' => ['obrigad*', 'valeu', 'vlw', 'brigad*', 'agradec*'],
        'saudacao'      => ['oi', 'oii', 'oie', 'ola', 'opa', 'eai', 'e ai', 'bom dia', 'boa tarde', 'boa noite'],
    ];

    /** Sinais de que a pessoa pergunta por preço ou disponibilidade de um item. */
    private const PEDE_PRODUTO = [
        'tem', 'vende*', 'preco*', 'valor', 'quanto', 'custa', 'custam', 'quero', 'queria', 'gostaria', 'sabor', 'sabores', 'quais', 'qual',
    ];

    /** Palavras comuns nos nomes e descrições que não identificam um item. */
    private const COMUNS = [
        'esfirra', 'esfirras', 'esfiha', 'esfihas', 'com', 'sem', 'das', 'dos', 'para', 'por', 'uma', 'uns', 'qual', 'quais', 'tem',
        'especial', 'casa', 'hora', 'feito', 'bem', 'melhor', 'escolha', 'sua', 'custo', 'beneficio', 'desconto',
        'temperos', 'temperada', 'cremoso', 'classica', 'irresistivel', 'gelados', 'meio', 'finas', 'ervas', 'copo', 'natural',
        'mineral', 'artesanal', 'dez', 'vinte', 'mistas', 'moida', 'fina', 'desfiado', 'refogado', 'derretida', 'vermelho', 'preta',
    ];

    /** Minúsculas, sem acento nem pontuação, com espaços simples. */
    public static function normalizar(string $texto): string
    {
        $texto = strtr(mb_strtolower($texto, 'UTF-8'), [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'é' => 'e', 'ê' => 'e', 'è' => 'e',
            'í' => 'i', 'ì' => 'i', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ò' => 'o', 'ú' => 'u', 'ü' => 'u', 'ç' => 'c',
        ]);

        return trim(preg_replace('/[^a-z0-9]+/', ' ', $texto));
    }

    /**
     * @param  array $produtos Produtos disponíveis (nome, descricao, categoria)
     * @return array{0: string, 1: array}|null [assunto, produtos citados]
     */
    public static function detectar(string $mensagem, array $produtos = []): ?array
    {
        $texto = self::normalizar($mensagem);

        $assunto = self::procurar($texto, self::ANTES_DO_PRODUTO);
        if ($assunto !== null) {
            return [$assunto, []];
        }

        if (self::casaAlgum($texto, self::PEDE_PRODUTO) || self::totalPalavras($texto) <= 3) {
            $achados = self::buscarProdutos($texto, $produtos);
            if ($achados) {
                return ['produto', $achados];
            }
        }

        $assunto = self::procurar($texto, self::DEPOIS_DO_PRODUTO);
        // "oi" no meio de uma pergunta longa não é só um cumprimento.
        if ($assunto === 'saudacao' && self::totalPalavras($texto) > 5) {
            return null;
        }

        return $assunto !== null ? [$assunto, []] : null;
    }

    public static function totalPalavras(string $texto): int
    {
        return count(array_filter(explode(' ', self::normalizar($texto))));
    }

    /**
     * Produtos citados pelo nome ou categoria ("doces") ou, se não houver,
     * pela descrição. Ficam só os que combinam com mais palavras da mensagem.
     */
    private static function buscarProdutos(string $texto, array $produtos): array
    {
        $termos = array_filter(
            explode(' ', $texto),
            static fn(string $t): bool => strlen($t) >= 3 && !in_array($t, self::COMUNS, true)
        );
        if (!$termos) {
            return [];
        }

        foreach ([['nome', 'categoria'], ['descricao']] as $campos) {
            $pontos = [];
            foreach ($produtos as $i => $p) {
                $conteudo = implode(' ', array_map(static fn(string $c): string => (string) $p[$c], $campos));
                $palavras = array_diff(explode(' ', self::normalizar($conteudo)), self::COMUNS);
                $total = 0;
                foreach ($termos as $termo) {
                    foreach ($palavras as $palavra) {
                        if (self::mesmaPalavra($termo, $palavra)) {
                            $total++;
                            break;
                        }
                    }
                }
                if ($total > 0) {
                    $pontos[$i] = $total;
                }
            }
            if ($pontos) {
                $melhores = array_keys($pontos, max($pontos), true);
                return array_map(static fn(int $i): array => $produtos[$i], $melhores);
            }
        }

        return [];
    }

    /** Aceita plural simples e abreviação ("refri" → "refrigerante"). */
    private static function mesmaPalavra(string $termo, string $palavra): bool
    {
        return $termo === $palavra
            || rtrim($termo, 's') === rtrim($palavra, 's')
            || (strlen($termo) >= 5 && str_starts_with($palavra, $termo));
    }

    private static function procurar(string $texto, array $mapa): ?string
    {
        foreach ($mapa as $assunto => $termos) {
            if (self::casaAlgum($texto, $termos)) {
                return $assunto;
            }
        }
        return null;
    }

    private static function casaAlgum(string $texto, array $termos): bool
    {
        foreach ($termos as $termo) {
            $padrao = preg_quote(rtrim($termo, '*'), '/') . (str_ends_with($termo, '*') ? '[a-z0-9]*' : '');
            if (preg_match("/\\b{$padrao}\\b/", $texto)) {
                return true;
            }
        }
        return false;
    }
}
