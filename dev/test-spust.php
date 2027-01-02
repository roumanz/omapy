<?php
// Zkouška rozhodování ve web/spust.php, nic nestahuje: php dev/test-spust.php
declare(strict_types=1);
const ZKOUSKA = true;
require __DIR__ . '/../web/spust.php';

$ted = gmmktime(10, 5, 0, 1, 2, 2027);
$beh = static fn(float $predHodin, string $vysledek = 'success', string $stav = 'completed', int $trvani = 3000): array
    => ['zacatek' => $ted - (int) ($predHodin * 3600), 'trvani' => $trvani, 'stav' => $stav, 'vysledek' => $vysledek];
$pripady = [
    'bez historie' => [[], 0, 0, true],
    'včera, dnes ještě ne' => [[$beh(12)], 0, 0, true],
    'dnes hotovo' => [[$beh(3)], 0, 0, false],
    'dnes hotovo, mapy zbývají' => [[$beh(3)], 29, 0, true],
    'právě běží' => [[$beh(1, '', 'in_progress'), $beh(12)], 29, 0, false],
    'čeká ve frontě' => [[$beh(0.1, '', 'queued')], 29, 0, false],
    'před chvílí spuštěno, v seznamu ještě není' => [[$beh(12)], 29, $ted - 400, false],
    'spuštěno dávno, v seznamu se neobjevilo' => [[$beh(12)], 0, $ted - 3600, true],
    'chyba před 2 h' => [[$beh(2, 'failure')], 29, 0, false],
    'chyba před 7 h' => [[$beh(7, 'failure')], 0, 0, true],
    'osm běhů za den stačí' => [array_map($beh, [2, 3, 4, 5, 6, 7, 8, 9]), 29, 0, false],
    'sedm běhů ještě nestačí' => [array_map($beh, [2, 3, 4, 5, 6, 7, 8]), 29, 0, true],
    'včera moc běhů, dnes ještě ne' => [array_map($beh, [11, 12, 13, 14, 15, 16, 17, 18, 19]), 0, 0, true],
    'krátké záložní běhy se nepočítají' => [[...array_map($beh, [2, 3, 4, 5, 6, 7, 8]), $beh(9, 'success', 'completed', 11)], 29, 0, true],
    'osmý je starší než den' => [array_map($beh, [2, 3, 4, 5, 6, 7, 8, 25]), 29, 0, true],
];
foreach ($pripady as $nazev => [$behy, $ceka, $spusteno, $cekano]) {
    [$vysledek, $duvod] = rozhodni($behy, $ceka, $spusteno, $ted);
    if ($vysledek !== $cekano) {
        echo "CHYBA: $nazev ($duvod)\n";
        exit(1);
    }
}
echo 'testy spouštění v pořádku, případů: ', count($pripady), "\n";
