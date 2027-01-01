<?php
/**
 * Stáhne data z mapového portálu ČSOS do složky data:
 *   - embarga.json při každém spuštění,
 *   - archiv-RRRR.json po obdobích, při každém spuštění nejvýš jedno zastaralé,
 *   - doma-*.json: přehled map z osobních archivů DOMA, při každém spuštění nejvýš jeden zastaralý cizí a k tomu archiv O-map,
 *   - zavody-RRRR.json: závody z ORISu pro roky, ve kterých jsou embarga.
 * Spouští ho CRON (stačí jednou za 12 hodin), lze ho otevřít i v prohlížeči.
 *
 * Když se stažení nepovede, zůstanou na webu poslední platná data.
 */
declare(strict_types=1);

const ZDROJ = 'https://mapy.ceskyorientak.cz/api/select';
const ORIS = 'https://oris.ceskyorientak.cz/API/';
// Úrovně závodů, na které se vyhlašují embarga (MČR, žebříčky A a B, poháry, vícedenní...). Bez filtru ORIS odpovídá desítky sekund.
const UROVNE = '1,2,3,7,8,9,10,12,14,16,17';
const SLOZKA = __DIR__ . '/data';
const ZAMEK = SLOZKA . '/aktualizace.lock';
const MIN_ROZESTUP = 1800; // s; brání tomu, aby cizí návštěvy skriptu zatěžovaly portál
const STARI_ARCHIVU = 3 * 86400; // s; mladší období se znovu nestahuje
const STARI_DOMA = 7 * 86400; // s; mladší osobní archiv se znovu nestahuje
const STARI_VLASTNIHO = 6 * 3600; // s; archiv O-map běží na stejném hostingu, obnovuje se při každém spuštění CRONu

// Osobní archivy v aplikaci DOMA: soubor => [název na webu, adresa, uživatel, číselná řada]. Názvy souborů jsou i v app.js.
// Číselná řada odlišuje mapy z různých archivů, na portálu ČSOS tak vysoká čísla nejsou.
// Uživatel null znamená celý archiv: všechny uživatele a i mapy mimo Česko.
const DOMA = [
    'martijan' => ['Martijan', 'https://martijan.cz/maps/', 'martijan', 100000000],
    'hnizdil' => ['Hnízdil', 'https://hnizdil.pf.ujep.cz/', 'hnizdil', 101000000],
    'fyzio' => ['Fyzio Liberec', 'https://www.fyzio-liberec.cz/doma/', 'Marek', 102000000],
    'omap' => ['O-map', 'https://mapy.rouman.eu/', null, 103000000],
];
const CESKO = [12.0, 48.5, 18.95, 51.1]; // západ, jih, východ, sever

const STARI_ZAVODU = 6 * 3600; // s; mladší rok se znovu nestahuje
const CASOVY_LIMIT = 15; // s; po něm už se nezačíná stahovat další soubor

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

function stahniText(string $adresa): string
{
    $ch = curl_init($adresa);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'EmbargaBot/1.0',
        CURLOPT_HTTPHEADER => ['Accept: application/json, text/html;q=0.9'], // bez Accept portál vrací 406
    ]);
    $telo = curl_exec($ch);
    $kod = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $chyba = curl_error($ch);

    if ($telo === false || $kod !== 200) {
        throw new RuntimeException("Zdroj neodpověděl správně (HTTP $kod) $chyba");
    }
    return $telo;
}

function stahniJson(string $adresa): array
{
    $json = json_decode(stahniText($adresa), true);
    if (!is_array($json)) {
        throw new RuntimeException('Zdroj nevrátil platný JSON.');
    }
    return $json;
}

function stahni(array $sloupce, string $podminka): array
{
    $dotaz = [];
    foreach ($sloupce as $s) {
        $dotaz[] = 'select%5B%5D=' . rawurlencode($s);
    }
    $dotaz[] = 'where=' . rawurlencode($podminka);

    $json = stahniJson(ZDROJ . '?' . implode('&', $dotaz));
    if (($json['status'] ?? '') !== 'success' || !is_array($json['data'] ?? null)) {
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
function uloz(string $soubor, string $klic, array $zaznamy, bool $smiBytPrazdny = false): int
{
    $cesta = SLOZKA . '/' . $soubor;
    $pocet = count($zaznamy);
    $pred = 0;
    if (is_file($cesta) && preg_match('/"pocet":(\d+)/', (string) file_get_contents($cesta, false, null, 0, 200), $m)) {
        $pred = (int) $m[1];
    }
    if (($pocet === 0 && !$smiBytPrazdny) || $pocet < $pred / 2) {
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

/** Uloží embarga a do $roky doplní roky, pro které jsou potřeba závody z ORISu. */
function aktualizujEmbarga(array &$roky): int
{
    $sloupce = ['id', 'title', 'patron', 'map_sport', 'embargo_until', 'shape_kml'];
    $zaznamy = [];
    foreach (stahni($sloupce, 'has_embargo = true') as $r) {
        $datum = (string) ($r['embargo_until'] ?? '');
        $rok = (int) substr($datum, 0, 4);
        if ($rok >= 2000 && $rok <= (int) date('Y') + 3) {
            $roky[$rok] = $rok;
        }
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
    $sloupce = ['id', 'title', 'patron', 'year', 'scale', 'map_sport', 'has_jpg', 'preview_identifier',
        'locality', 'issued_by', 'area_size', 'map_type', 'equidistance', 'shape_kml'];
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
            'klic' => (string) ($r['map_type'] ?? ''),
            'ekvidistance' => (float) ($r['equidistance'] ?? 0), // m
            'nahled' => !empty($r['has_jpg']) && preg_match('/^[1-9]\d*[A-Za-z]?$/', $nahled) ? $nahled : null,
            'misto' => trim((string) ($r['locality'] ?? ''), " \t\r\n-"), // pomlčka znamená nevyplněno
            'vydavatel' => trim((string) ($r['issued_by'] ?? ''), " \t\r\n-"),
            'plocha' => round((float) ($r['area_size'] ?? 0), 2), // km²
        ], (string) ($r['shape_kml'] ?? ''));
    }
    return uloz("archiv-$nazev.json", 'mapy', $zaznamy);
}

function aktualizujZavody(int $rok): int
{
    $json = stahniJson(ORIS . '?' . http_build_query([
        'format' => 'json',
        'method' => 'getEventList',
        'all' => 1,
        'datefrom' => "$rok-01-01",
        'dateto' => "$rok-12-31",
        'level' => UROVNE,
    ]));
    if (($json['Status'] ?? '') !== 'OK' || !is_array($json['Data'] ?? null)) {
        throw new RuntimeException('ORIS vrátil neočekávanou odpověď.');
    }
    $zaznamy = [];
    foreach ($json['Data'] as $z) {
        $zaznamy[] = json_encode([
            'id' => (int) $z['ID'],
            'nazev' => trim((string) $z['Name']),
            'datum' => (string) $z['Date'],
            'kluby' => array_values(array_filter([$z['Org1']['Abbr'] ?? '', $z['Org2']['Abbr'] ?? ''])),
            'sport' => (int) ($z['Sport']['ID'] ?? 0),
            'zruseno' => !empty($z['Cancelled']),
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }
    return uloz("zavody-$rok.json", 'zavody', $zaznamy, true);
}

/** Čistý text z kousku HTML. */
function text(string $html): string
{
    return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
}

/** Uživatelé archivu DOMA ze seznamu na úvodní stránce: přihlašovací jméno => jméno. */
function uzivateleDoma(string $adresa): array
{
    preg_match_all('~<a[^>]+href="index\.php\?user=([^"&]+)"[^>]*>(.*?)</a>~su', stahniText($adresa . 'users.php?lang=cs'), $odkazy, PREG_SET_ORDER);
    $uzivatele = [];
    foreach ($odkazy as $o) {
        $uzivatele[urldecode($o[1])] = text($o[2]);
    }
    if (!$uzivatele) {
        throw new RuntimeException('Na stránce není seznam uživatelů.');
    }
    return $uzivatele;
}

/** Data přehledové mapy jednoho uživatele DOMA. */
function mapyDoma(string $adresa, string $uzivatel): array
{
    $html = stahniText($adresa . 'index.php?' . http_build_query([
        'user' => $uzivatel, 'categoryID' => 0, 'year' => 0, 'filter' => '', 'displayMode' => 'overviewMap', 'lang' => 'cs',
    ]));
    // Archiv O-map má data v samostatném bloku JSON.
    if (preg_match('~id="mapova-data"[^>]*>~', $html, $m, PREG_OFFSET_CAPTURE)) {
        $od = $m[0][1] + strlen($m[0][0]);
        $data = json_decode(substr($html, $od, (int) strpos($html, '</script>', $od) - $od), true);
        if (!is_array($data) || !array_key_exists('mapy', $data)) {
            throw new RuntimeException("Data přehledové mapy nejdou přečíst ($uzivatel).");
        }
        return $data['mapy'] ?? []; // uživatel bez map má null
    }
    if (strpos($html, '<p class="nic">') !== false) {
        return []; // uživatel archivu O-map, který zatím žádnou mapu nemá
    }
    // Původní DOMA má data o všech mapách v jednom řádku JavaScriptu.
    $znacka = 'overviewMapData = ';
    $od = strpos($html, $znacka);
    $do = $od === false ? false : strpos($html, "\n", $od);
    if ($od === false || $do === false) {
        throw new RuntimeException("Na stránce nejsou data přehledové mapy ($uzivatel).");
    }
    $od += strlen($znacka);
    $mapy = json_decode(rtrim(substr($html, $od, $do - $od), "; \r\n"), true);
    if (!is_array($mapy)) {
        throw new RuntimeException("Data přehledové mapy nejdou přečíst ($uzivatel).");
    }
    return $mapy;
}

/** Přehled map z archivu DOMA. Bere jen název, místo, datum a rohy mapy, ne časy ani trasy. */
function aktualizujDoma(string $soubor): int
{
    [$archiv, $adresa, $jediny, $rada] = DOMA[$soubor];
    $zaznamy = [];
    foreach ($jediny === null ? uzivateleDoma($adresa) : [$jediny => ''] as $uzivatel => $autor) {
        $uzivatel = (string) $uzivatel; // jméno ze samých číslic by PHP v klíči změnilo na číslo
        $spolecne = ['archiv' => $archiv] + ($autor === '' ? [] : ['autor' => $autor]);
        array_push($zaznamy, ...zaznamyDoma(mapyDoma($adresa, $uzivatel), $spolecne, $adresa, $uzivatel, $rada, $jediny === null));
    }
    return uloz("doma-$soubor.json", 'doma', $zaznamy);
}

function zaznamyDoma(array $mapy, array $spolecne, string $adresa, string $uzivatel, int $rada, bool $iZahranicni): array
{
    [$zapad, $jih, $vychod, $sever] = CESKO;
    $zaznamy = [];
    foreach ($mapy as $m) {
        $x = (float) ($m['MapCenter']['Longitude'] ?? 0);
        $y = (float) ($m['MapCenter']['Latitude'] ?? 0);
        $popis = (string) ($m['TooltipMarkup'] ?? '');
        // <div><img ...></div><div>Název (dd.mm.rrrr)<br/>místo, pořadatel<br/>Kategorie...
        $vCesku = $x >= $zapad && $x <= $vychod && $y >= $jih && $y <= $sever;
        if ((!$vCesku && !$iZahranicni) || count($m['Corners'] ?? []) !== 4
            || !preg_match('~</div><div>(.*?)\s*\((\d\d?)\.\s?(\d\d?)\.\s?(\d{4})\)<br\s*/?>(.*?)<br~su', $popis, $c)) {
            continue;
        }
        $cislo = (int) $m['MapId'];
        $body = array_map(static fn(array $r): string => $r['Longitude'] . ',' . $r['Latitude'], $m['Corners']);
        $zaznamy[] = zaznam([
            'id' => $rada + $cislo,
            'nazev' => text($c[1]),
            'misto' => text($c[5]),
            'datum' => sprintf('%04d-%02d-%02d', $c[4], $c[3], $c[2]),
            'odkaz' => $adresa . 'show_map.php?' . http_build_query(['user' => $uzivatel, 'map' => $cislo]),
        ] + $spolecne, '<outerBoundaryIs><coordinates>' . implode(' ', $body) . '</coordinates>');
    }
    return $zaznamy;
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
$roky = [];

try {
    $zpravy[] = 'OK, uloženo embarg: ' . aktualizujEmbarga($roky);
} catch (Throwable $e) {
    $chyba = true;
    $zpravy[] = 'CHYBA embarg: ' . $e->getMessage() . ' Zůstávají předchozí data.';
}

// Nejdřív chybějící období, potom to nejdéle neobnovené.
$stari = [];
foreach (array_keys(OBDOBI) as $nazev) {
    $cesta = SLOZKA . "/archiv-$nazev.json";
    // Soubor bez mapových klíčů je ze starší verze skriptu, stáhne se znovu hned.
    $platny = is_file($cesta) && strpos((string) file_get_contents($cesta, false, null, 0, 2000), '"klic":') !== false;
    $stari[$nazev] = $platny ? (int) filemtime($cesta) : 0;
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

// Osobní archivy: všechny chybějící, nejvýš jeden zastaralý cizí a vlastní při každém spuštění.
$stari = [];
foreach (array_keys(DOMA) as $nazev) {
    $cesta = SLOZKA . "/doma-$nazev.json";
    // Celý archiv bez autorů je ze starší verze skriptu, stáhne se znovu hned.
    $platny = is_file($cesta) && (DOMA[$nazev][2] !== null || strpos((string) file_get_contents($cesta, false, null, 0, 2000), '"autor":') !== false);
    $stari[$nazev] = $platny ? (int) filemtime($cesta) : 0;
}
asort($stari);
$obnoveno = false;
foreach ($stari as $nazev => $zmeneno) {
    if (microtime(true) - $zacatek > CASOVY_LIMIT) {
        break;
    }
    $vlastni = DOMA[$nazev][2] === null;
    if ($zmeneno > 0 && (($obnoveno && !$vlastni) || time() - $zmeneno < ($vlastni ? STARI_VLASTNIHO : STARI_DOMA))) {
        continue;
    }
    try {
        $zpravy[] = "OK, DOMA $nazev, uloženo map: " . aktualizujDoma($nazev);
        $obnoveno = $obnoveno || ($zmeneno > 0 && !$vlastni);
    } catch (Throwable $e) {
        // Cizí osobní web smí mít výpadek, aktualizace kvůli němu neselže.
        $zpravy[] = "Nepovedlo se, DOMA $nazev: " . $e->getMessage();
    }
}

// Nejdřív chybějící roky od nejnovějšího, potom ty nejdéle neobnovené. Skončený rok už se neobnovuje.
rsort($roky);
$stari = [];
foreach ($roky as $rok) {
    $cesta = SLOZKA . "/zavody-$rok.json";
    $zmeneno = is_file($cesta) ? (int) filemtime($cesta) : 0;
    if ($zmeneno < mktime(0, 0, 0, 1, 15, $rok + 1) && time() - $zmeneno > STARI_ZAVODU) {
        $stari[$rok] = $zmeneno;
    }
}
asort($stari);
foreach (array_keys($stari) as $rok) {
    if (microtime(true) - $zacatek > CASOVY_LIMIT) {
        $zpravy[] = 'Další roky z ORISu se stáhnou při příštím spuštění.';
        break;
    }
    try {
        $zpravy[] = "OK, ORIS $rok, uloženo závodů: " . aktualizujZavody($rok);
    } catch (Throwable $e) {
        $chyba = true;
        $zpravy[] = "CHYBA ORIS $rok: " . $e->getMessage() . ' Zůstávají předchozí data.';
    }
}

konec($chyba ? 500 : 200, implode("\n", $zpravy));
