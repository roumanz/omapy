<?php
/**
 * Spouští na GitHubu workflow Hotové mapy. Plánované běhy totiž GitHub občas vynechá.
 * Volá ho CRON jednou za hodinu, lze ho otevřít i v prohlížeči. Workflow spustí, jen když je potřeba:
 *   - dnes (UTC) ještě neběželo,
 *   - po posledním běhu zbyly mapy na příště,
 *   - poslední běh skončil chybou a uběhlo PO_CHYBE.
 * Co zjistil a udělal, zapíše do data/spousteni.json, ukazuje to stránka stav.html.
 *
 * Klíč ke GitHubu je v nastaveni-spousteni.php, soubor vytváří workflow Nasazení na hosting.
 */
declare(strict_types=1);

const SLOZKA_DAT = __DIR__ . '/data';
const SOUBOR_STAVU = SLOZKA_DAT . '/spousteni.json';
const WORKFLOW = 'hotove-mapy.yml';
const ROZESTUP_DOTAZU = 300; // s; brání tomu, aby cizí návštěvy skriptu zatěžovaly GitHub
const NEJVYS_ZA_DEN = 8; // běhů za 24 hodin, i těch ručních; první běh dne proběhne vždycky
const PRAZDNY_BEH = 60; // s; kratší běh jen zjistil, že dnešní mapy už jsou, a do limitu se nepočítá
const PO_CHYBE = 6 * 3600; // s
const NABEH = 900; // s; tak dlouho se čeká, než se spuštěný běh objeví v seznamu
const UDALOSTI = 20; // kolik posledních spuštění a chyb se pamatuje

/**
 * Má se workflow spustit? Vrací [ano/ne, důvod].
 * $behy: od nejnovějšího, [zacatek => čas, trvani => s, stav => 'completed' a jiné, vysledek => 'success' a jiné].
 * $ceka: kolik map zbylo na příště. $spusteno: kdy ho tenhle skript spustil naposledy.
 */
function rozhodni(array $behy, int $ceka, int $spusteno, int $ted): array
{
    foreach ($behy as $b) {
        if ($b['stav'] !== 'completed') {
            return [false, 'Workflow právě běží nebo čeká na spuštění.'];
        }
    }
    $posledni = $behy[0] ?? null;
    if ($spusteno > ($posledni['zacatek'] ?? 0) + 60 && $ted - $spusteno < NABEH) {
        return [false, 'Workflow je spuštěné, čeká se, až se objeví v seznamu.'];
    }
    if ($posledni === null || gmdate('Y-m-d', $posledni['zacatek']) !== gmdate('Y-m-d', $ted)) {
        return [true, 'Dnes ještě neběželo.'];
    }
    $zaDen = count(array_filter($behy, static fn(array $b): bool => $ted - $b['zacatek'] < 86400 && $b['trvani'] >= PRAZDNY_BEH));
    if ($zaDen >= NEJVYS_ZA_DEN) {
        return [false, "Za posledních 24 hodin už proběhlo běhů: $zaDen, další počká."];
    }
    if ($posledni['vysledek'] !== 'success') {
        return $ted - $posledni['zacatek'] >= PO_CHYBE
            ? [true, 'Poslední běh se nepovedl, zkouší se znovu.']
            : [false, 'Poslední běh se nepovedl, nový pokus bude 6 hodin po něm.'];
    }
    return $ceka > 0 ? [true, "Zbývá map: $ceka."] : [false, 'Dnes už proběhlo a nic nezbývá.'];
}

/** Dotaz na GitHub, vrací [kód, tělo jako pole, platnost klíče nebo null]. */
function github(string $klic, string $adresa, ?array $telo = null): array
{
    $platnost = null;
    $ch = curl_init("https://api.github.com/repos/$adresa");
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 25,
        CURLOPT_USERAGENT => 'EmbargaBot/1.0',
        CURLOPT_HTTPHEADER => ['Accept: application/vnd.github+json', 'X-GitHub-Api-Version: 2022-11-28', "Authorization: Bearer $klic"],
        CURLOPT_HEADERFUNCTION => static function ($ch, string $radek) use (&$platnost): int {
            if (preg_match('/^github-authentication-token-expiration:\s*(.+?)\s*$/i', $radek, $m)) {
                $platnost = strtotime($m[1]) ?: null;
            }
            return strlen($radek);
        },
    ] + ($telo === null ? [] : [CURLOPT_POSTFIELDS => json_encode($telo)]));
    $odpoved = curl_exec($ch);
    $kod = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if ($odpoved === false) {
        throw new RuntimeException('GitHub neodpověděl: ' . curl_error($ch));
    }
    if ($kod === 401) {
        throw new RuntimeException('GitHub klíč odmítl, nejspíš mu skončila platnost.');
    }
    if ($kod === 403 || $kod === 404) {
        throw new RuntimeException("GitHub dotaz nepovolil (HTTP $kod). Klíč potřebuje k repozitáři oprávnění Actions: Read and write.");
    }
    if ($kod < 200 || $kod > 299) {
        throw new RuntimeException("GitHub odpověděl chybou (HTTP $kod).");
    }
    return [$kod, json_decode((string) $odpoved, true) ?: [], $platnost];
}

function cas(?int $kdy): ?string
{
    return $kdy ? gmdate('Y-m-d\TH:i:s\Z', $kdy) : null;
}

if (defined('ZKOUSKA')) {
    return; // test potřebuje jen funkce
}

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

function skonci(int $kod, string $zprava): void
{
    http_response_code($kod);
    echo $zprava, "\n";
    exit;
}

if (!is_dir(SLOZKA_DAT) && !mkdir(SLOZKA_DAT, 0755, true)) {
    skonci(500, 'Nejde vytvořit složka data.');
}
$zamek = fopen(SLOZKA_DAT . '/spousteni.lock', 'c+');
if ($zamek === false || !flock($zamek, LOCK_EX | LOCK_NB)) {
    skonci($zamek === false ? 500 : 200, $zamek === false ? 'Do složky data nejde zapisovat.' : 'Kontrola už běží.');
}
$ted = time();
$stav = is_file(SOUBOR_STAVU) ? json_decode((string) file_get_contents(SOUBOR_STAVU), true) ?: [] : [];
if ($ted - (int) strtotime($stav['kontrola'] ?? '1970-01-01') < ROZESTUP_DOTAZU) {
    skonci(200, 'Přeskočeno, poslední kontrola proběhla před méně než 5 minutami.');
}

$stav['kontrola'] = cas($ted);
$stav['chyba'] = false;
$udalost = null;
try {
    $nastaveni = is_file(__DIR__ . '/nastaveni-spousteni.php') ? require __DIR__ . '/nastaveni-spousteni.php' : [];
    $klic = (string) ($nastaveni['klic'] ?? '');
    if ($klic === '') {
        throw new RuntimeException('Chybí klíč ke GitHubu.');
    }
    $cesta = $nastaveni['repozitar'] . '/actions/workflows/' . WORKFLOW;
    [, $odpoved, $stav['klicDo']] = github($klic, "$cesta/runs?per_page=10");
    $stav['klicDo'] = cas($stav['klicDo']);
    $behy = [];
    $stav['behy'] = [];
    foreach ($odpoved['workflow_runs'] ?? [] as $b) {
        $zacatek = (int) strtotime($b['created_at']);
        $behy[] = ['zacatek' => $zacatek, 'trvani' => (int) strtotime($b['updated_at']) - $zacatek, 'stav' => $b['status'], 'vysledek' => $b['conclusion']];
        $stav['behy'][] = [
            'zacatek' => cas($zacatek), 'konec' => $b['status'] === 'completed' ? cas((int) strtotime($b['updated_at'])) : null,
            'vysledek' => $b['conclusion'], 'zpusob' => $b['event'], 'odkaz' => $b['html_url'],
        ];
    }
    $prehled = is_file(__DIR__ . '/mapy/prehled.json') ? json_decode((string) file_get_contents(__DIR__ . '/mapy/prehled.json'), true) : [];
    [$spustit, $stav['zprava']] = rozhodni($behy, (int) ($prehled['ceka'] ?? 0), (int) strtotime($stav['spusteno'] ?? '1970-01-01'), $ted);
    if ($spustit) {
        github($klic, "$cesta/dispatches", ['ref' => 'main']);
        $stav['spusteno'] = cas($ted);
        $stav['zprava'] = 'Spuštěno. ' . $stav['zprava'];
        $udalost = $stav['zprava'];
    }
} catch (Throwable $e) {
    $stav['chyba'] = true;
    $stav['zprava'] = $e->getMessage();
    $udalost = 'Chyba: ' . $e->getMessage();
}
if ($udalost !== null) {
    $stav['udalosti'] = array_slice(array_merge([['kdy' => cas($ted), 'co' => $udalost]], $stav['udalosti'] ?? []), 0, UDALOSTI);
}

$json = json_encode($stav, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
$docasny = SOUBOR_STAVU . '.tmp';
if (file_put_contents($docasny, $json) !== strlen($json) || !rename($docasny, SOUBOR_STAVU)) {
    skonci(500, 'Stav se nepodařilo zapsat. ' . $stav['zprava']);
}
skonci($stav['chyba'] ? 500 : 200, $stav['zprava']);
