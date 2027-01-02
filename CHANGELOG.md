# Změny

## 2. 1. 2027
- Hotové mapy spouští hosting každou hodinu podle potřeby, protože GitHub plánované běhy vynechává. Plán na GitHubu je zrušený.
- Stránka Stav aktualizací ukazuje, kdy se ozval hosting, jak dopadly poslední běhy a kolik map čeká.
- Závod, který má v ORISu disciplínu sprint, dostane sprintovou mapu i ve větším prostoru.
- Sprintové hotové mapy jsou čitelnější: mají méně vrstevnic ve vodě, drobných plošek, zdvojených čar podél plotů a stromů nakreslených přes plot, zákazům vstupu přibyl chybějící okraj. Náhled se kreslí z upravené mapy.
- Hotové mapy se můžou předělávat až osmkrát za den místo čtyřikrát, změny se tak na web dostanou dřív.

## 1. 1. 2027
- Lesní hotové mapy mají srázy, skály, stromořadí, prameny, studny, věže a další drobné objekty.
- Lesní hotové mapy hlídají nejmenší mezery mezi značkami podle ISOM 2017-2. Vrstevnice, srázy a potoky ustupují cestám.
- Lesní hotové mapy mají zřetelné kupky, prohlubně a rýhy z výškopisu a spádovky v prohlubních. Vedení těsně podél cest, krátké osamocené pěšiny a vrstevnice v rybnících se nekreslí.
- Zakázané plochy v lesních mapách mají černou hranici (okraj pozemku, ne zaměřený plot) a cesty přes ně bílý okraj. Tečky pole končí kousek před cestou.
- Zelená v lesních mapách sahá do výšky porostu 10 m a má dva stupně. Ploché kupky se kreslí pomocnou vrstevnicí, chatové kolonie a zahrádkářské osady jako zakázané plochy.
- Zelený je v lesních mapách i vyšší les do 18 m, který podle staršího laserového měření vyrostl teprve nedávno. Chybné výšky za státní hranicí už nemůžou vytvořit falešné paseky.
- Typ, měřítko a ekvidistance mapy v seznamu archivu i u map v prostoru embarga. Lesní a sprintové mapy rozliší mapový klíč, i ve filtru sportů.
- Názvy stažených hotových map: datum, závod, klub a číslo embarga.
- Sprint se pozná i tehdy, když jsou embarga víkendu na portálu proti ORISu prohozená.

## 31. 12. 2026
- Lesní hotové mapy ukazují paseky a mladý porost podle výšky porostu z leteckých snímků ČÚZK.
- Hotová mapa i jako ZIP pro další kreslení: k mapě pro OOMapper a OCAD je připojené ortofoto, stínovaný reliéf, podrobné vrstevnice, katastr a technická mapa kraje. Vrstevnice mají v OCADu nadmořskou výšku.
- Hotové mapy pro OCAD jsou ve formátu OCAD 2018, takže je nemusí při otevření převádět.
- Hotová mapa prostoru u sprintových embarg: náhled a stažení pro OOMapper a OCAD, s vyznačeným embargem. Vytváří se automaticky Sprintovkou z omapa.cz a obnovuje jednou za měsíc.
- Hotové mapy i u lesních embarg, 1:10 000 nebo 1:15 000 s vrstevnicemi po 5 nebo 2,5 m. Vrstevnice dělá Stahovač podkladů z omapa.cz, cesty, vodu, porost a budovy doplní ZABAGED. Velké prostory se počítají po částech a spojí.
- Sprinty, které portál vede jako běžný OB, se poznají podle ohlášené mapy nebo ORISu.
- Interval vrstevnic sprintových map 2 nebo 2,5 m podle mapy závodu na portálu ČSOS, ORISu nebo starší sprintové mapy stejného prostoru.
- Ikonka hotové mapy v seznamu embarg a vysvětlení, kdy mapy vznikají.
- Map starter se u map mimo Česko otevře rovnou s připraveným územím.

## 29. 12. 2026
- Odkaz na omapa.cz, který rovnou otevře okolí embarga nebo mapy ve Stahovači podkladů i ve Sprintovce, u map mimo Česko odkaz na Map starter.
- Celý archiv O-map včetně zahraničních map.
- Vlastní ikona webu a odkaz na Mapařinu v horní liště.

## 28. 12. 2026
- Nová záložka s mapami z osobních archivů DOMA, mapy se ukazují i u embarg.
- Osobní archiv O-map.
- Hledání v archivu podle místa, vydavatele a čísla mapy.
- Stažení obrysu embarga nebo mapy jako GPX a GeoJSON.
- Prohlížeč náhledů se zvětšováním a slučování blízkých map do koleček.
- Aktuální poloha na mapě.
- Odkaz přímo na konkrétní embargo nebo mapu.
- Embarga se ukážou hned, nečekají na načtení podkladu. Knihovna mapy je přímo v projektu.
- Datum u přehledu novinek.
- Společný vzhled nástrojů O-Tools.
- Automatické nasazení z GitHubu.

## 27. 12. 2026
- První verze: embarga pro orientační sporty na mapě a v seznamu.
- Archiv map ČSOS s obrysy, filtry a odkazem na náhled, u embarga i mapy, které leží v jeho prostoru.
- Odkaz na závod v ORISu, přehled novinek a volitelný podklad Mapy.com.
- Slučování blízkých embarg do koleček a oprava posunutých souřadnic.
- Filtry nabízejí jen kluby a sporty ze zvoleného období.
