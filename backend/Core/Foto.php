<?php
/**
 * backend/Core/Foto.php
 * Fotos de produtos enviadas pelo painel.
 *
 * O navegador já manda a foto reduzida, em duas larguras (até 960px e até
 * 480px). Aqui o conteúdo é conferido e gravado com nome aleatório e extensão
 * definida pelo servidor: nada do nome original é aproveitado.
 */

namespace Core;

final class Foto
{
    private const PASTA  = __DIR__ . '/../../assets/images/';
    private const SUB    = 'enviadas/';
    private const TIPOS  = [IMAGETYPE_WEBP => 'webp', IMAGETYPE_JPEG => 'jpg'];
    private const MAXIMO = 1_500_000; // bytes por arquivo

    /**
     * Confere e grava as duas versões.
     *
     * @param  mixed $foto ['grande' => base64, 'pequena' => base64]
     * @return string valor para a coluna `imagem`
     * @throws \InvalidArgumentException se não for uma foto aceita
     */
    public static function salvar(mixed $foto): string
    {
        [$grande, $tipo]      = self::conferir(is_array($foto) ? $foto['grande'] ?? null : null, 960);
        [$pequena, $tipoPeq]  = self::conferir(is_array($foto) ? $foto['pequena'] ?? null : null, 480);
        if ($tipo !== $tipoPeq) {
            throw new \InvalidArgumentException('Foto inválida.');
        }

        $nome = self::SUB . bin2hex(random_bytes(12)) . '.' . $tipo;
        try {
            self::gravar(self::PASTA . $nome, $grande);
            self::gravar(self::PASTA . '480/' . $nome, $pequena);
        } catch (\Throwable $e) {
            self::apagar($nome);
            throw $e;
        }

        return $nome;
    }

    /** Apaga uma foto enviada pelo painel; as que vieram com o site ficam. */
    public static function apagar(?string $nome): void
    {
        if ($nome === null || !preg_match('#^enviadas/[a-f0-9]{24}\.(webp|jpg)$#', $nome)) {
            return;
        }
        foreach ([self::PASTA . $nome, self::PASTA . '480/' . $nome] as $arquivo) {
            if (is_file($arquivo)) {
                unlink($arquivo);
            }
        }
    }

    /** @return array{0: string, 1: string} [conteúdo, extensão] */
    private static function conferir(mixed $base64, int $larguraMaxima): array
    {
        $bytes = is_string($base64) && strlen($base64) <= self::MAXIMO * 1.4 ? base64_decode($base64, true) : false;
        $info  = $bytes ? @getimagesizefromstring($bytes) : false;

        if (!$info || !isset(self::TIPOS[$info[2]]) || strlen($bytes) > self::MAXIMO
            || $info[0] < 1 || $info[0] > $larguraMaxima || $info[1] < 1 || $info[1] > $larguraMaxima * 3) {
            throw new \InvalidArgumentException('Foto inválida. Escolha outra imagem.');
        }

        return [$bytes, self::TIPOS[$info[2]]];
    }

    private static function gravar(string $arquivo, string $bytes): void
    {
        $pasta = dirname($arquivo);
        if ((!is_dir($pasta) && !mkdir($pasta, 0755, true) && !is_dir($pasta))
            || file_put_contents($arquivo, $bytes, LOCK_EX) !== strlen($bytes)) {
            throw new \RuntimeException("Não foi possível gravar a foto em {$pasta}");
        }
    }
}
