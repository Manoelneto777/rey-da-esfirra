<?php
/**
 * tests/chatbot.php — assunto das mensagens e horário da loja.
 * Não usa banco nem IA. Rode com: php tests/chatbot.php
 */
declare(strict_types=1);

require __DIR__ . '/../backend/Core/Config.php';
require __DIR__ . '/../backend/Core/Loja.php';
require __DIR__ . '/../backend/Core/Intencao.php';

use Core\Intencao;
use Core\Loja;

$falhas = 0;
$total  = 0;
function conferir(string $caso, mixed $esperado, mixed $obtido): void
{
    global $falhas, $total;
    $total++;
    if ($esperado !== $obtido) {
        $falhas++;
        echo "FALHOU: {$caso}\n  esperado: " . json_encode($esperado, JSON_UNESCAPED_UNICODE)
           . "\n  obtido:   " . json_encode($obtido, JSON_UNESCAPED_UNICODE) . "\n";
    }
}

$produtos = array_map(static fn(array $p): array => array_combine(['nome', 'categoria', 'descricao'], $p), [
    ['Esfirra de Carne', 'Tradicionais', 'Carne moida temperada com cebola'],
    ['Esfirra de Queijo', 'Tradicionais', 'Mussarela derretida'],
    ['Esfirra de Carne Seca c/ cream cheese', 'Especiais', 'Carne seca e cream cheese'],
    ['Esfirra de Camarao', 'Premium', 'Camarao refogado no alho'],
    ['Esfirra Doce de Banana', 'Doces', 'Banana caramelizada com canela'],
    ['Áçai', 'Doces', 'Áçai copo 300ml'],
    ['Combo 20 Mix', 'Combos', 'Vinte esfirras mistas a sua escolha melhor custo-beneficio'],
    ['Refrigerante Lata', 'Bebidas', 'Coca-Cola Guarana ou Sprite bem gelados 350ml'],
    ['Coca Cola', 'Bebidas', 'Coca Cola 1L'],
]);

$assuntos = [
    'Cardápio' => 'cardapio', 'Horários' => 'horarios', 'Localização' => 'localizacao', 'Preços' => 'precos', 'Delivery' => 'delivery',
    'quanto custa a entrega?' => 'delivery', 'Vocês entregam em Cachoeira?' => 'delivery', 'qual o pedido mínimo?' => 'delivery',
    'quais bairros vocês atendem?' => 'delivery',
    'como funciona a entrega?' => 'delivery', 'aceita pix?' => 'pagamento', 'posso pagar com cartão na entrega?' => 'pagamento',
    'vocês estão abertos agora?' => 'horarios', 'que horas fecha hoje' => 'horarios', 'boa noite, estão abertos?' => 'horarios',
    'onde fica a loja?' => 'localizacao', 'meu pedido não chegou' => 'atendimento', 'quero falar com atendente' => 'atendimento',
    'quero cancelar' => 'atendimento', 'tem opção vegetariana?' => 'restricoes', 'posso retirar no balcão?' => 'retirada',
    'quero fazer um pedido' => 'como_pedir', 'quero fazer meu pedido' => 'como_pedir', 'quais os sabores?' => 'cardapio',
    'quanto custa?' => 'precos', 'oi' => 'saudacao', 'Boa tarde!' => 'saudacao', 'obrigada' => 'agradecimento',
    'qual a capital da França?' => null, 'oi queria saber se vocês fazem festa infantil' => null, 'asdf' => null,
    'qual a melhor?' => null,
];
foreach ($assuntos as $mensagem => $esperado) {
    conferir($mensagem, $esperado, Intencao::detectar($mensagem, $produtos)[0] ?? null);
}

$citados = [
    'qual o valor da esfirra de carne?' => ['Esfirra de Carne', 'Esfirra de Carne Seca c/ cream cheese'],
    'tem carne seca?' => ['Esfirra de Carne Seca c/ cream cheese'],
    'tem coca?' => ['Coca Cola'], 'tem guaraná?' => ['Refrigerante Lata'], 'refri' => ['Refrigerante Lata'],
    'tem açaí?' => ['Áçai'], 'camarão' => ['Esfirra de Camarao'], 'quais doces vocês têm?' => ['Esfirra Doce de Banana', 'Áçai'],
    'tem doce de banana?' => ['Esfirra Doce de Banana'], 'quais as especiais?' => ['Esfirra de Carne Seca c/ cream cheese'],
    'quero 3 de queijo' => ['Esfirra de Queijo'], 'quais bebidas tem?' => ['Refrigerante Lata', 'Coca Cola'],
];
foreach ($citados as $mensagem => $esperado) {
    [$assunto, $achados] = Intencao::detectar($mensagem, $produtos) ?? [null, []];
    conferir($mensagem, ['produto', $esperado], [$assunto, array_column($achados, 'nome')]);
}

$fuso = new DateTimeZone('America/Bahia');
$horas = [ // 2026-12-21 é segunda-feira
    '2026-12-21 12:59' => [false, 'hoje às 13h'], '2026-12-21 13:00' => [true, '22:30h'], '2026-12-21 22:29' => [true, '22:30h'],
    '2026-12-21 22:30' => [false, 'amanhã às 13h'], '2026-12-25 22:45' => [true, '23h'], '2026-12-27 22:00' => [false, 'amanhã às 13h'],
    '2026-12-27 00:10' => [false, 'hoje às 13h'],
];
foreach ($horas as $quando => [$aberta, $trecho]) {
    $s = Loja::status(new DateTimeImmutable($quando, $fuso));
    conferir("status {$quando}", [$aberta, true], [$s['aberta'], str_contains($s['texto'], $trecho)]);
}
$pausas = [ // [agora, pausado até, aberta?, trecho]
    ['2026-12-21 19:00', '2026-12-21 19:30', false, 'Voltamos às 19:30'],
    ['2026-12-21 19:30', '2026-12-21 19:30', true, '22:30h'],
    ['2026-12-21 22:10', '2026-12-21 22:40', false, 'pedidos hoje. Abrimos amanhã'],
    ['2026-12-21 09:00', '2026-12-22 00:00', false, 'pedidos hoje. Abrimos amanhã'],
    ['2026-12-21 12:00', '2026-12-21 12:30', false, 'Abrimos hoje às 13h'],
];
foreach ($pausas as [$agora, $ate, $aberta, $trecho]) {
    $s = Loja::situacaoEm(new DateTimeImmutable($agora, $fuso), new DateTimeImmutable($ate, $fuso));
    conferir("pausa {$agora}", [$aberta, true], [$s['aberta'], str_contains($s['texto'], $trecho)]);
}
// O fuso do servidor não pode mudar o resultado (15h UTC = 12h na Bahia).
conferir('status em UTC', false, Loja::status(new DateTimeImmutable('2026-12-21 15:00', new DateTimeZone('UTC')))['aberta']);

echo $falhas ? "\n{$falhas} de {$total} falharam.\n" : "OK: {$total} verificações.\n";
exit($falhas ? 1 : 0);
