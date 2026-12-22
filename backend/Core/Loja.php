<?php
/**
 * backend/Core/Loja.php
 * Dados e horário de funcionamento da loja, usados pelo chatbot e pelos pedidos.
 * Preços vêm da tabela `produtos`; taxa e mínimo, de Models\Pedido.
 * Ao alterar algo aqui, confira também a seção de contato do index.html.
 */

namespace Core;

final class Loja
{
    public const NOME          = 'Rey da Esfirra';
    public const ENDERECO      = 'Avenida Principal, 580 — Centro, Capoeiruçu — Bahia';
    public const WHATSAPP      = '(38) 99141-5141';
    public const TEMPO_ENTREGA = '30 a 50 min';
    public const FUSO          = 'America/Bahia';

    /** `semana` segue o padrão ISO: 1 = segunda … 7 = domingo. */
    public const GRADE = [
        ['dias' => 'Seg a Qui', 'semana' => [1, 2, 3, 4], 'abre' => '13:00', 'fecha' => '22:30'],
        ['dias' => 'Sex e Sáb', 'semana' => [5, 6],       'abre' => '13:00', 'fecha' => '23:00'],
        ['dias' => 'Domingo',   'semana' => [7],          'abre' => '13:00', 'fecha' => '22:00'],
    ];

    /** Grade em texto: ['Seg a Qui' => '13h às 22:30h', ...]. */
    public static function horarios(): array
    {
        $linhas = [];
        foreach (self::GRADE as $g) {
            $linhas[$g['dias']] = self::hora($g['abre']) . ' às ' . self::hora($g['fecha']);
        }
        return $linhas;
    }

    /**
     * Situação da loja no momento informado (padrão: agora).
     * @return array{aberta: bool, texto: string}
     */
    public static function status(?\DateTimeImmutable $agora = null): array
    {
        $fuso  = new \DateTimeZone(self::FUSO);
        $agora = ($agora ?? new \DateTimeImmutable())->setTimezone($fuso);
        $hora  = $agora->format('H:i');

        $hoje = self::gradeDoDia((int) $agora->format('N'));
        if ($hoje && $hora >= $hoje['abre'] && $hora < $hoje['fecha']) {
            return ['aberta' => true, 'texto' => 'Estamos abertos agora, até as ' . self::hora($hoje['fecha']) . '.'];
        }
        if ($hoje && $hora < $hoje['abre']) {
            return ['aberta' => false, 'texto' => 'Estamos fechados agora. Abrimos hoje às ' . self::hora($hoje['abre']) . '.'];
        }

        // Já fechou: procura o próximo dia com expediente.
        for ($i = 1; $i <= 7; $i++) {
            $grade = self::gradeDoDia((int) $agora->modify("+{$i} day")->format('N'));
            if ($grade) {
                $dia = $i === 1 ? 'amanhã' : "em {$i} dias";
                return ['aberta' => false, 'texto' => "Estamos fechados agora. Abrimos {$dia} às " . self::hora($grade['abre']) . '.'];
            }
        }
        return ['aberta' => false, 'texto' => 'Estamos fechados no momento.'];
    }

    /** Aceita pedidos agora? IGNORAR_HORARIO serve só para desenvolvimento. */
    public static function aceitaPedidos(): bool
    {
        return Config::get('IGNORAR_HORARIO') || self::status()['aberta'];
    }

    public static function brl(float $valor): string
    {
        return 'R$ ' . number_format($valor, 2, ',', '.');
    }

    private static function gradeDoDia(int $diaIso): ?array
    {
        foreach (self::GRADE as $g) {
            if (in_array($diaIso, $g['semana'], true)) {
                return $g;
            }
        }
        return null;
    }

    /** "13:00" → "13h"; "22:30" → "22:30h". */
    private static function hora(string $hora): string
    {
        return preg_replace('/:00$/', '', $hora) . 'h';
    }
}
