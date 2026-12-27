<?php
/**
 * Stáhne embarga z mapového portálu ČSOS a uloží je do data/embarga.json.
 * Spouští ho CRON (stačí jednou za 6-12 hodin), lze ho otevřít i v prohlížeči.
 *
 * Když se stažení nepovede, zůstanou na webu poslední platná data.
 */
declare(strict_types=1);

const ZDROJ = 'https://mapy.ceskyorientak.cz/api/select';
const SLOZKA = __DIR__ . '/data';
const VYSTUP = SLOZKA . '/embarga.json';
const ZAMEK = SLOZKA . '/aktualizace.lock';
const MIN_ROZESTUP = 1800; // s; brání tomu, aby cizí návštěvy skriptu zatěžovaly portál

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

function konec(int $kod, string $zprava): void
{
    http_response_code($kod);
    echo $zprava, "\n";
    exit;
}

function stahni(): array
{
    $sloupce = ['id', 'title', 'patron', 'year', 'map_sport', 'embargo_until', 'shape_kml'];
    $dotaz = [];
    foreach ($sloupce as $s) {
        $dotaz[] = 'select%5B%5D=' . rawurlencode($s);
    }
    $dotaz[] = 'where=' . rawurlencode('has_embargo = true');

    $ch = curl_init(ZDROJ . '?' . implode('&', $dotaz));
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'EmbargaBot/1.0',
        CURLOPT_HTTPHEADER => ['Accept: application/json'], // bez Accept portál vrací 406
    ]);
    $telo = curl_exec($ch);
    $kod = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $chyba = curl_error($ch);

    if ($telo === false || $kod !== 200) {
        throw new RuntimeException("Portál neodpověděl správně (HTTP $kod) $chyba");
    }
    $json = json_decode($telo, true);
    if (!is_array($json) || ($json['status'] ?? '') !== 'success' || !is_array($json['data'] ?? null)) {
        throw new RuntimeException('Portál vrátil neočekávanou odpověď.');
    }
    return $json['data'];
}

/** Vnější obrys z KML jako [[lon, lat], ...] */
function obrys(string $kml): array
{
    if (!preg_match('~<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>~s', $kml, $m)) {
        return [];
    }
    $body = [];
    foreach (preg_split('/\s+/', trim($m[1])) as $bod) {
        $c = explode(',', $bod);
        if (count($c) >= 2 && is_numeric($c[0]) && is_numeric($c[1])) {
            $body[] = [round((float) $c[0], 5), round((float) $c[1], 5)];
        }
    }
    if (count($body) < 3) {
        return [];
    }
    if ($body[0] !== $body[count($body) - 1]) {
        $body[] = $body[0];
    }
    return $body;
}

if (!is_dir(SLOZKA) && !mkdir(SLOZKA, 0755, true)) {
    konec(500, 'Nejde vytvořit složka data.');
}

$zamek = fopen(ZAMEK, 'c+');
if ($zamek === false) {
    konec(500, 'Do složky data nejde zapisovat.');
}
if (!flock($zamek, LOCK_EX | LOCK_NB)) {
    konec(200, 'Aktualizace už běží.');
}
$posledni = (int) stream_get_contents($zamek);
if (time() - $posledni < MIN_ROZESTUP) {
    konec(200, 'Přeskočeno, poslední pokus proběhl před méně než 30 minutami.');
}
ftruncate($zamek, 0);
rewind($zamek);
fwrite($zamek, (string) time());
fflush($zamek);

try {
    $polozky = [];
    foreach (stahni() as $r) {
        $datum = (string) ($r['embargo_until'] ?? '');
        $polozky[] = [
            'id' => (int) $r['id'],
            'nazev' => trim((string) ($r['title'] ?? '')),
            'klub' => trim((string) ($r['patron'] ?? '')),
            'sport' => (string) ($r['map_sport'] ?? ''),
            // Rok 1970 je v portálu jen náhrada za chybějící datum.
            'do' => preg_match('/^(?!1970)\d{4}-\d\d-\d\d/', $datum) ? substr($datum, 0, 10) : null,
            'obrys' => obrys((string) ($r['shape_kml'] ?? '')),
        ];
    }

    $stare = is_file(VYSTUP) ? json_decode((string) file_get_contents(VYSTUP), true) : null;
    $pred = is_array($stare) ? count($stare['embarga'] ?? []) : 0;
    if (count($polozky) === 0 || count($polozky) < $pred / 2) {
        throw new RuntimeException('Podezřele málo záznamů: ' . count($polozky) . " (dříve $pred).");
    }

    $json = json_encode(
        ['aktualizovano' => gmdate('Y-m-d\TH:i:s\Z'), 'embarga' => $polozky],
        JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR
    );
    $docasny = VYSTUP . '.tmp';
    if (file_put_contents($docasny, $json) !== strlen($json) || !rename($docasny, VYSTUP)) {
        throw new RuntimeException('Data se nepodařilo zapsat.');
    }
} catch (Throwable $e) {
    konec(500, 'CHYBA: ' . $e->getMessage() . ' Zůstávají předchozí data.');
}

konec(200, 'OK, uloženo embarg: ' . count($polozky));
