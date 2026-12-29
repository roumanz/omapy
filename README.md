# omapy

Embargované prostory a archiv map pro orientační sporty v Česku na mapě i v seznamu.

**Živá verze:** https://o-tools.rouman.eu/omapy/

## Co umí

- embarga: aktuální i starší, s datem, do kdy platí
- archiv map ČSOS: obrysy, rok, měřítko, místo, plocha a odkaz na náhled mapy na portálu
- u každého embarga seznam archivních map, které v jeho prostoru leží
- u embarga odkaz na závod v [ORISu](https://oris.ceskyorientak.cz/), i když má v ORISu jiný termín
- přehled map z několika osobních archivů [DOMA](https://github.com/matstroeng/doma) s odkazem na originál
- prohlížeč náhledů se zvětšováním kolečkem, obrázky se načítají přímo z portálu ČSOS a z osobních archivů
- mapa a seznam vedle sebe, na mobilu s přepínáním
- blízká embarga se na mapě republiky slučují do koleček s počtem
- odkaz přímo na konkrétní embargo nebo mapu
- aktuální poloha na mapě, zůstává jen v prohlížeči
- kliknutí do mapy vypíše všechny mapy na daném místě
- filtr podle období, klubu a názvu, v archivu i podle sportu, místa, vydavatele a čísla mapy
- stažení obrysu embarga nebo mapy jako GPX a GeoJSON
- odkaz na nástroje [omapa.cz](https://omapa.cz/), které rovnou otevřou okolí embarga nebo mapy: Stahovač podkladů, Sprintovka a mimo Česko Map starter
- topografický a letecký podklad ČÚZK nebo OpenStreetMap
- export vyfiltrovaného seznamu do CSV

## Jak to funguje

1. CRON pravidelně spouští `web/aktualizace.php`.
2. Skript stáhne embarga z [mapového portálu ČSOS](https://mapy.ceskyorientak.cz/) do `web/data/embarga.json`. Archiv je rozdělený podle období do souborů `web/data/archiv-RRRR.json` a při každém spuštění se obnoví nejvýš jedno období starší než 3 dny.
3. Z ORISu stáhne celostátní závody pro roky, ve kterých jsou embarga, do `web/data/zavody-RRRR.json`. Embargo se závodem páruje prohlížeč podle klubu, data, sportu a názvu, společné číslo závodu totiž neexistuje.
4. Z osobních archivů DOMA stáhne přehled map v Česku do `web/data/doma-*.json`: název, místo, datum, obrys a odkaz. Časy, trasy ani obrazy map nestahuje. Každý cizí archiv obnovuje jednou za týden. Z archivu O-map bere mapy všech uživatelů, i ty mimo Česko, a obnovuje ho při každém spuštění CRONu. Seznam archivů je v `aktualizace.php` a `app.js`.
5. Stránka čte jen tyto soubory, takže návštěvníci portál nezatěžují. Z archivu si prohlížeč stáhne jen zvolené období.

Když se stažení nepovede, zůstanou na webu poslední platná data. Skript se nespustí častěji než jednou za 30 minut.

Databáze ani sestavení projektu nejsou potřeba. Mapu kreslí [MapLibre GL JS](https://maplibre.org/), která je uložená přímo ve složce `web` (verze 4.7.1), aby mapa nezávisela na cizím serveru.

## Instalace na hosting

Potřebuješ PHP 7.4 nebo novější s rozšířením cURL a možnost nastavit CRON.

1. Nahraj obsah složky `web` na hosting. Může být i v podsložce.
2. Otevři v prohlížeči `https://tvoje-adresa/aktualizace.php`. Skript vytvoří složku `data` a vypíše, kolik embarg a map uložil. Pokud napíše, že další období stáhne příště, spusť ho po 30 minutách znovu.
3. Nastav CRON na stejnou adresu, stačí jednou za 12 hodin.

### Podklad Mapy.com (nepovinné)

Zkopíruj `web/nastaveni.vzor.js` jako `web/nastaveni.js`, vlož do něj svůj klíč z [developer.mapy.com](https://developer.mapy.com/) a nahraj ho na hosting. Soubor s klíčem se do Gitu neukládá. Klíč ale uvidí každý návštěvník webu, proto si u něj hlídej spotřebu. Bez klíče se podklad v nabídce neukáže.

Rozhraní portálu ČSOS není veřejně zdokumentované a může se změnit. Pokud chceš provozovat vlastní kopii, domluv se předem se správci portálu a nezkracuj interval aktualizace.

### Automatické nasazení z GitHubu (nepovinné)

Workflow `.github/workflows/nasazeni.yml` po každé změně složky `web` ve větvi `main` nahraje web přes šifrované FTP. Složku `data` nechává být. V nastavení repozitáře (Settings → Secrets and variables → Actions) potřebuje tyto secrets:

- `FTP_SERVER`: adresa FTP serveru bez `ftp://`
- `FTP_LOGIN` a `FTP_HESLO`: ideálně samostatný účet, který vidí jen do složky s webem
- `MAPY_COM_KLIC`: klíč k Mapy.com, nepovinný

## Spuštění na vlastním počítači (Windows)

PHP není potřeba. První příkaz stáhne data, druhý spustí web na http://localhost:8123/.

```powershell
powershell -ExecutionPolicy Bypass -File dev/snimek.ps1
powershell -ExecutionPolicy Bypass -File dev/server.ps1
```

## Data

Repozitář neobsahuje žádná stažená data a web nekopíruje obrazy map, jen odkazuje na náhledy na portálu. Práva k mapám mají jejich vydavatelé. Embarga a archiv spravuje Český svaz orientačních sportů a závazné jsou jen údaje na jeho [mapovém portálu](https://mapy.ceskyorientak.cz/). Tento projekt není oficiální službou ČSOS.

Mapové podklady: © ČÚZK, © přispěvatelé OpenStreetMap, případně © Seznam.cz a.s. a další.

## Změny

Co kdy přibylo, je v [CHANGELOG.md](CHANGELOG.md).

## Licence

Kód je pod [licencí MIT](LICENSE), přiložená knihovna MapLibre GL JS má [vlastní licenci](web/maplibre-gl-LICENSE.txt). Na data a mapové podklady se licence nevztahuje.
