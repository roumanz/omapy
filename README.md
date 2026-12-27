# omapy

Přehled embargovaných prostorů pro orientační sporty v Česku na mapě i v seznamu.

**Živá verze:** https://o-tools.rouman.eu/omapy/

## Co umí

- mapa a seznam embarg vedle sebe, na mobilu s přepínáním
- filtr podle období, klubu, sportu a názvu závodu
- topografický a letecký podklad ČÚZK nebo OpenStreetMap
- export vyfiltrovaného seznamu do CSV

## Jak to funguje

1. CRON pravidelně spouští `web/aktualizace.php`.
2. Skript jedním dotazem stáhne embarga z [mapového portálu ČSOS](https://mapy.ceskyorientak.cz/) a uloží je do `web/data/embarga.json`.
3. Stránka čte jen tento soubor, takže návštěvníci portál nezatěžují.

Když se stažení nepovede, zůstanou na webu poslední platná data. Skript se nespustí častěji než jednou za 30 minut.

Databáze ani sestavení projektu nejsou potřeba. Mapu kreslí [MapLibre GL JS](https://maplibre.org/), která se načítá z CDN unpkg.

## Instalace na hosting

Potřebuješ PHP 7.4 nebo novější s rozšířením cURL a možnost nastavit CRON.

1. Nahraj obsah složky `web` na hosting. Může být i v podsložce.
2. Otevři v prohlížeči `https://tvoje-adresa/aktualizace.php`. Skript vytvoří složku `data` a vypíše `OK, uloženo embarg: …`.
3. Nastav CRON na stejnou adresu, stačí jednou za 12 hodin.

Rozhraní portálu ČSOS není veřejně zdokumentované a může se změnit. Pokud chceš provozovat vlastní kopii, domluv se předem se správci portálu a nezkracuj interval aktualizace.

## Spuštění na vlastním počítači (Windows)

PHP není potřeba. První příkaz stáhne data, druhý spustí web na http://localhost:8123/.

```powershell
powershell -ExecutionPolicy Bypass -File dev/snimek.ps1
powershell -ExecutionPolicy Bypass -File dev/server.ps1
```

## Data

Repozitář neobsahuje žádná stažená data. Embarga spravuje Český svaz orientačních sportů a závazné jsou jen údaje na jeho [mapovém portálu](https://mapy.ceskyorientak.cz/). Tento projekt není oficiální službou ČSOS.

Mapové podklady: © ČÚZK, © přispěvatelé OpenStreetMap.

## Licence

Kód je pod [licencí MIT](LICENSE). Na data a mapové podklady se licence nevztahuje.
