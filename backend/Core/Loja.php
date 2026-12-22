<?php
/**
 * backend/Core/Loja.php
 * Dados da loja usados pelo chatbot (respostas manuais e contexto da IA).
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
    public const PAGAMENTO     = 'PIX, cartões e dinheiro';
    public const HORARIOS      = [
        'Seg a Qui' => '13h às 22:30h',
        'Sex e Sáb' => '13h às 23h',
        'Domingo'   => '13h às 22h',
    ];

    public static function brl(float $valor): string
    {
        return 'R$ ' . number_format($valor, 2, ',', '.');
    }
}
