<?php
/**
 * Stáhne data z mapového portálu ČSOS do složky data:
 *   - embarga.json při každém spuštění,
 *   - archiv-RRRR.json po obdobích, při každém spuštění nejvýš jedno zastaralé.
 * Spouští ho CRON (stačí jednou za 12 hodin), lze ho otevřít i v prohlížeči.
 *
 * Když se stažení nepovede, zůstanou na webu poslední platná data.
 */
declare(strict_types=1);

const ZDROJ = 'https://mapy.ceskyorientak.cz/api/select';
const SLOZKA = __DIR__ . '/data';
const ZAMEK = SLOZKA . '/aktualizace.lock';
const MIN_ROZESTUP = 1800; // s; brání tomu, aby cizí návštěvy skriptu zatěžovaly portál
const STARI_ARCHIVU = 3 * 86400; // s; mladší období se znovu nestahuje
const CASOVY_LIMIT = 15; // s; po něm už se nezačíná stahovat další období

// Stavy map, které portál sám ukazuje veřejnosti.
const VEREJNE = "state IN ('archived', 'saved_without_filing', 'approved', 'completed', 'finalized', 'final_change_requested')";

// Období archivu: název souboru => [od roku, do roku]. Stejné dělení je v app.js.
const OBDOBI = [
    '2020' => [2020, 9999],
    '2015' => [2015, 2019],
    '2010' => [2010, 2014],
    '2000' => [2000, 2009],
    '1990' => [1990, 1999],
    '1980' => [1980, 1989],
    '1950' => [0, 1979],
];

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

function konec(int $kod, string $zprava): void
{
    http_response_code($kod);
    echo $zprava, "\n";
    exit;
}

function stahni(array $sloupce, string $podminka): array
{
    $dotaz = [];
    foreach ($sloupce as $s) {
        $dotaz[] = 'select%5B%5D=' . rawurlencode($s);
    }
    $dotaz[] = 'where=' . rawurlencode($podminka);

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

/** Vnější obrys z KML jako JSON text [[lon,lat],...]. Text šetří paměť, bodů jsou statisíce. */
function obrys(string $kml): string
{
    if (!preg_match('~<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>~s', $kml, $m)) {
        return '[]';
    }
    $body = [];
    foreach (preg_split('/\s+/', trim($m[1])) as $bod) {
        $c = explode(',', $bod);
        if (count($c) >= 2 && is_numeric($c[0]) && is_numeric($c[1])) {
            $body[] = '[' . json_encode(round((float) $c[0], 5)) . ',' . json_encode(round((float) $c[1], 5)) . ']';
        }
    }
    if (count($body) < 3) {
        return '[]';
    }
    if ($body[0] !== $body[count($body) - 1]) {
        $body[] = $body[0];
    }
    return '[' . implode(',', $body) . ']';
}

/** Záznam jako JSON text včetně obrysu. */
function zaznam(array $udaje, string $kml): string
{
    $json = json_encode($udaje, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    return substr($json, 0, -1) . ',"obrys":' . obrys($kml) . '}';
}

/** Uloží záznamy, pokud jich není podezřele málo proti minulé verzi. */
function uloz(string $soubor, string $klic, array $zaznamy): int
{
    $cesta = SLOZKA . '/' . $soubor;
    $pocet = count($zaznamy);
    $pred = 0;
    if (is_file($cesta) && preg_match('/"pocet":(\d+)/', (string) file_get_contents($cesta, false, null, 0, 200), $m)) {
        $pred = (int) $m[1];
    }
    if ($pocet === 0 || $pocet < $pred / 2) {
        throw new RuntimeException("Podezřele málo záznamů: $pocet (dříve $pred).");
    }
    $json = '{"aktualizovano":"' . gmdate('Y-m-d\TH:i:s\Z') . '","pocet":' . $pocet
        . ',"' . $klic . '":[' . implode(',', $zaznamy) . ']}';
    $docasny = $cesta . '.tmp';
    if (file_put_contents($docasny, $json) !== strlen($json) || !rename($docasny, $cesta)) {
        throw new RuntimeException('Data se nepodařilo zapsat.');
    }
    return $pocet;
}

function aktualizujEmbarga(): int
{
    $sloupce = ['id', 'title', 'patron', 'map_sport', 'embargo_until', 'shape_kml'];
    $zaznamy = [];
    foreach (stahni($sloupce, 'has_embargo = true') as $r) {
        $datum = (string) ($r['embargo_until'] ?? '');
        $zaznamy[] = zaznam([
            'id' => (int) $r['id'],
            'nazev' => trim((string) ($r['title'] ?? '')),
            'klub' => trim((string) ($r['patron'] ?? '')),
            'sport' => (string) ($r['map_sport'] ?? ''),
            // Rok 1970 je v portálu jen náhrada za chybějící datum.
            'do' => preg_match('/^(?!1970)\d{4}-\d\d-\d\d/', $datum) ? substr($datum, 0, 10) : null,
        ], (string) ($r['shape_kml'] ?? ''));
    }
    return uloz('embarga.json', 'embarga', $zaznamy);
}

function aktualizujArchiv(string $nazev, int $od, int $do): int
{
    $sloupce = ['id', 'title', 'patron', 'year', 'scale', 'map_sport', 'has_jpg', 'preview_identifier', 'shape_kml'];
    $zaznamy = [];
    foreach (stahni($sloupce, VEREJNE . " AND year >= $od AND year <= $do") as $r) {
        $nahled = (string) ($r['preview_identifier'] ?? '');
        $zaznamy[] = zaznam([
            'id' => (int) $r['id'],
            'nazev' => trim((string) ($r['title'] ?? '')),
            'klub' => trim((string) ($r['patron'] ?? '')),
            'sport' => (string) ($r['map_sport'] ?? ''),
            'rok' => (int) $r['year'],
            'meritko' => (int) ($r['scale'] ?? 0),
            'nahled' => !empty($r['has_jpg']) && preg_match('/^[1-9]\d*[A-Za-z]?$/', $nahled) ? $nahled : null,
        ], (string) ($r['shape_kml'] ?? ''));
    }
    return uloz("archiv-$nazev.json", 'mapy', $zaznamy);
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

$zacatek = microtime(true);
$zpravy = [];
$chyba = false;

try {
    $zpravy[] = 'OK, uloženo embarg: ' . aktualizujEmbarga();
} catch (Throwable $e) {
    $chyba = true;
    $zpravy[] = 'CHYBA embarg: ' . $e->getMessage() . ' Zůstávají předchozí data.';
}

// Nejdřív chybějící období, potom to nejdéle neobnovené.
$stari = [];
foreach (array_keys(OBDOBI) as $nazev) {
    $cesta = SLOZKA . "/archiv-$nazev.json";
    $stari[$nazev] = is_file($cesta) ? (int) filemtime($cesta) : 0;
}
asort($stari);
$obnoveno = false;
foreach ($stari as $nazev => $zmeneno) {
    if (microtime(true) - $zacatek > CASOVY_LIMIT) {
        $zpravy[] = 'Další období archivu se stáhnou při příštím spuštění.';
        break;
    }
    if ($zmeneno > 0 && ($obnoveno || time() - $zmeneno < STARI_ARCHIVU)) {
        break;
    }
    try {
        [$od, $do] = OBDOBI[$nazev];
        $zpravy[] = "OK, archiv od roku $nazev, uloženo map: " . aktualizujArchiv((string) $nazev, $od, $do);
        $obnoveno = $obnoveno || $zmeneno > 0;
    } catch (Throwable $e) {
        $chyba = true;
        $zpravy[] = "CHYBA archivu od roku $nazev: " . $e->getMessage() . ' Zůstávají předchozí data.';
    }
}

konec($chyba ? 500 : 200, implode("\n", $zpravy));
