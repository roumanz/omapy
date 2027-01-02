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
- hotová mapa prostoru u platných embarg, sprintová i lesní: náhled a soubory pro OOMapper a OCAD s vyznačeným embargem, u sprintových i ZIP s připojenými podklady pro další kreslení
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
- `KLIC_SPOUSTENI`: klíč ke GitHubu pro spouštění hotových map z hostingu, nepovinný

### Hotové mapy (nepovinné)

Workflow `.github/workflows/hotove-mapy.yml` zkontroluje platná embarga a pomocí [příkazu omapa](https://omapa.cz/prikaz/NAVOD.md) vytvoří mapy, které chybí, jsou z minulého měsíce nebo se jim změnilo embargo. Do mapy zakreslí obrys embarga a na hosting do složky `mapy` nahraje `.omap`, `.ocd`, náhled a přehled `prehled.json`. Používá stejné FTP secrets jako nasazení. Workflow spouští hosting, vlastní plán nemá, protože GitHub plánované běhy občas vynechá. Ve frontě může čekat jen jeden běh, další spuštění ho zruší.

#### Spouštění z hostingu

`web/spust.php` volá CRON jednou za hodinu. Workflow spustí, když ten den ještě neběželo, když zbývají mapy na příště nebo 6 hodin po nepovedeném běhu, nejvýš osmkrát za 24 hodin (první běh dne proběhne vždycky). Výsledek ukazuje stránka `stav.html`. Zkouška rozhodování: `php dev/test-spust.php`.

1. Na GitHubu vytvoř [fine-grained token](https://github.com/settings/personal-access-tokens/new) jen pro tenhle repozitář s oprávněním Actions: Read and write.
2. Vlož ho do secretu `KLIC_SPOUSTENI` a spusť workflow Nasazení na hosting, které ho uloží do `nastaveni-spousteni.php`.
3. Nastav CRON na `https://tvoje-adresa/spust.php` jednou za hodinu.

#### Jak mapy vznikají

- Sprintové mapy dělá Sprintovka. Lesní mapy skládá `hotove-mapy/les.mjs`: vrstevnice bere ze Stahovače podkladů, cesty, vodu, porost a budovy ze ZABAGED a převádí je na symboly ISOM. Ploty neobsahují.
- Sprintovou mapu po Sprintovce upraví `sprint.mjs` podle pravidel čitelnosti ISSprOM 2019-2: smaže smyčky vrstevnic ve vodě, malé plošky přidá k okolí, vypustí obrubníky splývající s plotem nebo domem a osamocené kousky cest, doplní chybějící okraj zákazu vstupu a stromy nakreslené přes plot odsune nejvýš o 1 mm (4 m). Ploty, zdi, domy, vodu a zakázané plochy neubírá ani neposouvá; jediná změna je, že osamocený plot pod 3 mm dostane značku zdi. Když se úprava nepovede, zveřejní se mapa tak, jak přišla ze Sprintovky. Náhled na webu překreslí podle upravené mapy `obrazek.mjs`. Test: `node hotove-mapy/testy/sprint.mjs <složka omapa>`.
- Srázy jsou ze ZABAGED a podle DMR 5G se otočí po svahu (`srazy.mjs`). U skal dává ZABAGED jen obrys, hrany v něm hledá `skaly.mjs` podle sklonu nad 40°. Stromořadí, prameny, věže a další drobné objekty přidává `doplnky.mjs`. Když výškopis nebo tyto vrstvy neodpoví, mapa vznikne bez skal a srázy se neotočí.
- Mezery mezi značkami hlídá `rozestupy.mjs` podle ISOM 2017-2 (2.11.3): cesty zůstávají na místě, voda, srázy a vrstevnice od nich ustoupí nejvýš o 9 m. Skály leží na vrstevnicích, u srázů se vrstevnice přeruší. Spádovky v prohlubních, mezery mezi budovami, nejkratší osamocené cesty a vedení podél cest řeší `klic.mjs`.
- Kupky, prohlubně a rýhy hledá v DMR 5G `tvary.mjs`. Kupka má aspoň 1,5 m, plochá od 0,7 m se kreslí pomocnou vrstevnicí (103). Prohlubeň má aspoň 1,5 m, rýha 1 m hluboká a 40 m dlouhá, mimo zástavbu, cesty a vodu.
- `plochy.mjs` dává cestám přes zakázaný prostor (520) bílý pás, tečky pole (412.1 nad 401) ukončí před cestou a kreslí černou hranici 520.1. ISOM ji chce jen u zřetelného okraje, v datech ale ploty nejsou, proto je hranice kolem všech pozemků mimo místa, kde ji nahradí cesta, zeď, budova nebo voda.
- Testy lesních map: `node hotove-mapy/testy/rozestupy.mjs` a stejně `srazy`, `kresba`, `skaly`, `tvary`, `klic`, `plochy`, `porost`. Mezery v hotové mapě změří `node hotove-mapy/testy/citelnost.mjs mapa.omap`.
- Porost v lese určuje `hotove-mapy/porost.mjs` podle výšky: povrch (DMP) minus terén (DMR 5G). Do 1,5 m je paseka (403), do 8 m hustý mladý porost (408) a do 10 m pomalý běh (406), obojí jen s vyrovnanou výškou (směrodatná odchylka pod 3 m). Les do 18 m je také pomalý běh, pokud v laserovém DMP 1G (2009 až 2013) měl pod 4 m; když DMP 1G neodpoví, mapa vznikne bez něj. Hranice jsou změřené podle terénních map. Ostatní vyšší les zůstává bílý, protože podrost ze snímků vidět není. Plochy pod 600 m² a pruhy užší než 18 m se vynechávají. Když služba ČÚZK neodpoví, mapa vznikne bez porostu.
- Stahovač zvládne území do 5 km na delší straně. Větší prostor se rozdělí na díly s překryvem a vrstevnice se na švech spojí. Když nenavazují, mapa nevznikne.
- Portál vede některé sprinty jako běžný OB. Poznají se podle ohlášené mapy, nebo podle disciplíny v ORISu (prostor do 5 km²). Když jsou embarga víkendu na portálu proti ORISu prohozená, patří sprint malému prostoru a lesní závod velkému, i když jsou o den vedle.
- Za jednu noc proběhne nejvýš 12 běhů příkazu (sprintová mapa s balíčkem potřebuje dva), začíná se embargy, která mapu ještě nemají, a až pak se obnovují hotové mapy, obojí od nejbližšího závodu (`poradi.mjs`, test `node hotove-mapy/testy/poradi.mjs`). Embarga se stejným prostorem sdílejí jeden výpočet.
- Mapy vznikají po jedné. Neúplná se nezveřejní, na webu zůstane předchozí a zkusí se to další den, nejvýš třikrát za měsíc.
- Ke každé sprintové mapě vznikne ZIP pro další kreslení: mapa pro oba programy a k ní připojené ortofoto 25 cm, stínovaný reliéf, vrstevnice po 0,5 m, katastr a technická mapa kraje. Podklady stahuje Stahovač z omapa.cz, sestavuje je `hotove-mapy/podklady.mjs`. ZIP má kolem 12 MB na km², obvykle 20 až 55 MB.
- Soubory pro OCAD jsou ve formátu OCAD 2018 a vrstevnice sprintových map v nich mají nadmořskou výšku. Dopočítává ji `hotove-mapy/ocad.mjs` z přesných vrstevnic ze Stahovače, takže mapa bez balíčku ji nemá.
- Když některý podklad chybí, zkusí se balíček ještě dvakrát, vždy po 15 minutách. Mapa se zveřejní i bez něj a další pokus přijde až s novou mapou.
- Nová data krajů vycházejí ke konci měsíce, obnovuje se proto od 3. dne.
- Interval vrstevnic (sprint 2 nebo 2,5 m, les 5 nebo 2,5 m) a měřítko lesní mapy (1:10 000 nebo 1:15 000) určí první zdroj, který je zná: mapa ohlášená na portálu ČSOS ke stejnému závodu, popis mapy v ORISu, nejnovější mapa stejného druhu a prostoru. Jinak platí sprint 2 m, les 5 m a 1:10 000. Kontroluje se každou noc a při změně se mapa vytvoří znovu.
- Jednu mapu jde vytvořit znovu ručně: Actions → Hotové mapy → Run workflow a číslo embarga.
- Když si pořadatel mapu nepřeje, přidej číslo embarga do `hotove-mapy/vynechane.json` a spusť workflow. Mapa z webu zmizí a nová nevznikne.
- Příkaz z omapa.cz běží v samostatném kroku, který nemá přístup k heslům.

Mapy vznikají se souhlasem autora omapa.cz. Pro vlastní kopii se s ním domluv.

## Spuštění na vlastním počítači (Windows)

PHP není potřeba. První příkaz stáhne data, druhý spustí web na http://localhost:8123/.

```powershell
powershell -ExecutionPolicy Bypass -File dev/snimek.ps1
powershell -ExecutionPolicy Bypass -File dev/server.ps1
```

## Data

Repozitář neobsahuje žádná stažená data a web nekopíruje obrazy map z archivů, jen odkazuje na náhledy na portálu. Hotové mapy prostorů vznikají automaticky z dat ČÚZK (CC BY 4.0), DTM krajů ČR a OpenStreetMap (ODbL), v terénu je nikdo neověřil a nejsou to mapy závodů. Práva k mapám mají jejich vydavatelé. Embarga a archiv spravuje Český svaz orientačních sportů a závazné jsou jen údaje na jeho [mapovém portálu](https://mapy.ceskyorientak.cz/). Tento projekt není oficiální službou ČSOS.

Mapové podklady: © ČÚZK, © přispěvatelé OpenStreetMap, případně © Seznam.cz a.s. a další.

## Změny

Co kdy přibylo, je v [CHANGELOG.md](CHANGELOG.md).

## Licence

Kód je pod [licencí MIT](LICENSE), přiložená knihovna MapLibre GL JS má [vlastní licenci](web/maplibre-gl-LICENSE.txt). Na data a mapové podklady se licence nevztahuje.
