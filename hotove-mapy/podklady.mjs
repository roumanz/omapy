/**
 * Balíček pro další kreslení: hotová mapa s embargem a k ní připojené podklady ze Stahovače (omapa.cz).
 * Všechno leží v jedné složce, protože OCAD hledá podklady jen vedle mapy. Obě mapy sdílejí stejné obrázky.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { doplnVysky, doplnVyskyPomocnych, nactiVysky, naOcad2018 } from './ocad.mjs';

/** Podklady odspodu nahoru. `soubor` je jméno ve výstupu Stahovače, větší ortofoto má díly ortofoto_A1.jpg… */
const PODKLADY = [
  { soubor: /^ortofoto(_[A-Z]+\d+)?\.jpg$/, viditelny: true, popis: 'letecký snímek ČÚZK, 25 cm na pixel' },
  { soubor: /^stinovani\.png$/, popis: 'stínovaný reliéf z výškového modelu DMR 5G' },
  { soubor: /^vrstevnice_pomocne\.omap$/, popis: 'přesné nevyhlazené vrstevnice po 0,5 m' },
  { soubor: /^katastr_podklad\.omap$/, popis: 'hranice parcel a obrysy budov z katastru' },
  { soubor: /^dtm_podklad\.omap$/, nepovinny: true, popis: 'všechny čáry technické mapy kraje: ploty, zdi, obrubníky, schody' },
];
const NEPRUHLEDNOST_MAPY = 0.6; // aby bylo po otevření vidět ortofoto pod mapou
const SVETOVY_SOUBOR = { '.jpg': '.jgw', '.png': '.pgw' };

/** Volby pro příkaz omapa. */
export const VOLBY_STAHOVACE = [
  '--typ', 'sprint', '--format', 'omap', '--jen', 'pomocne,ortofoto,stinovani,katastr,dtm',
  '--ortofoto-rozliseni', '0.25', '--rozbalit', 'ano',
];

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const bezPripony = (jmeno) => jmeno.replace(/\.[^.]+$/, '');

/** Měřítko, natočení a počátek mapy. Vektorové podklady pro OCAD sedí, jen když je mají stejné. */
function umisteni(omap) {
  const [geo] = omap.match(/<georeferencing [\s\S]*?<\/georeferencing>/) || [];
  const [hlavicka] = geo?.match(/<georeferencing [^>]*>/) || [];
  const [bod] = geo?.match(/<ref_point [^>]*>/) || [];
  const [, projekce] = geo?.match(/<projected_crs[^>]*>\s*<spec[^>]*>([^<]+)</) || [];
  if (!hlavicka || !bod || !projekce) throw new Error('V mapě chybí umístění.');
  return { otisk: `${hlavicka}${bod}${projekce}`, projekce };
}

/** Nadmořské výšky přesných vrstevnic. Stahovač je ukládá do shapefilu, v mapě pro OOMapper nejsou. */
async function prectiVysky(slozka) {
  const [shp, dbf] = await Promise.all(['shp', 'dbf'].map((p) => readFile(path.join(slozka, `vrstevnice_pomocne.${p}`))));
  return nactiVysky(shp, dbf);
}

/** Vybere z výstupu Stahovače podklady a přečte je. */
async function nactiPodklady(slozka) {
  const jmena = (await readdir(slozka)).sort();
  const podklady = [];
  for (const druh of PODKLADY) {
    const nalezene = jmena.filter((j) => druh.soubor.test(j));
    if (!nalezene.length && !druh.nepovinny) throw new Error(`Ve Stahovači chybí podklad ${druh.soubor.source}.`);
    for (const jmeno of nalezene) {
      const svet = SVETOVY_SOUBOR[path.extname(jmeno)];
      podklady.push({
        jmeno, popis: druh.popis, viditelny: Boolean(druh.viditelny), obrazek: Boolean(svet),
        data: await readFile(path.join(slozka, jmeno)),
        svet: svet && { jmeno: bezPripony(jmeno) + svet, data: await readFile(path.join(slozka, bezPripony(jmeno) + svet)) },
      });
    }
  }
  return podklady;
}

/** Připojí podklady k mapě, která zatím žádné nemá. Cesty jsou jen jména souborů, mapa je hledá vedle sebe. */
export function pripojPodklady(omap, podklady) {
  const { projekce } = umisteni(omap);
  const sablony = podklady.map(({ jmeno, obrazek }) => (obrazek
    ? `<template type="TemplateImage" open="true" name="${xml(jmeno)}" path="${xml(jmeno)}" relpath="${xml(jmeno)}" georef="true">`
      + `<crs_spec>${projekce}</crs_spec></template>`
    // OOMapper zkouší u map napřed `path` vůči své pracovní složce, proto je v něm cesta, která neexistuje.
    : `<template type="TemplateMap" open="true" name="${xml(jmeno)}" path="/neexistuje/${xml(jmeno)}" relpath="${xml(jmeno)}" georef="true"/>`
  ) + '\n').join('');
  const pohled = podklady.map(({ viditelny }, i) => (
    `<ref template="${i}"${viditelny ? ' visible="true"' : ''} opacity="1"/>`)).join('');
  const nahrad = (text, vyraz, cim) => {
    if (!vyraz.test(text)) throw new Error('Mapa má nečekaný zápis podkladů.');
    return text.replace(vyraz, () => cim);
  };
  const pocet = podklady.length;
  let vysledek = nahrad(omap, /<templates count="0" first_front_template="0">\n?/, `<templates count="${pocet}" first_front_template="${pocet}">\n${sablony}`);
  vysledek = nahrad(vysledek, /<map opacity="1" visible="true"\/>\s*<templates count="0"\s*(\/>|><\/templates>)/,
    `<map opacity="${NEPRUHLEDNOST_MAPY}" visible="true"/><templates count="${pocet}">${pohled}</templates>`);
  return vysledek;
}

function ctiMe({ nazev, jmeno, datum, podklady, zdrojeDtm }) {
  const sirka = Math.max(...podklady.map((p) => bezPripony(p.jmeno).length)) + 2;
  return [
    `${nazev}: mapa embargovaného prostoru s podklady`,
    `Vytvořeno ${datum} automaticky na https://o-tools.rouman.eu/omapy/ pomocí https://omapa.cz/`,
    '',
    'POZOR',
    'Mapa vznikla automaticky, v terénu ji nikdo neověřil a není to mapa závodu.',
    'Než do prostoru vyrazíš, ověř si podmínky embarga.',
    '',
    'JAK ZAČÍT',
    '1. Celý ZIP rozbal a soubory nech pohromadě v jedné složce, jinak se podklady nenačtou.',
    `2. OpenOrienteering Mapper: otevři ${jmeno}.omap.`,
    `   OCAD 2018 a novější: otevři ${jmeno}.ocd.`,
    '3. Podklady jsou už připojené a sedí na mapu. Vidět je napřed ortofoto, ostatní si zapni:',
    '   OOMapper: Podklady -> Okno s nastavením podkladů, OCAD: Background Map -> Background Map Manager.',
    '4. V OOMapperu je mapa trochu průhledná, aby pod ní bylo vidět ortofoto.',
    '   Vrátíš to v okně podkladů posuvníkem u řádku s mapou. V OCADu ortofoto zakrývá mapa,',
    '   přepni dole v liště Normal Mode na Draft Mode.',
    '5. V OCADu mají vrstevnice v mapě i v podkladu nadmořskou výšku podle modelu DMR 5G.',
    '6. Obrys embarga má vlastní symboly 992 a 993 (v OOMapperu i vlastní část mapy), takže jde snadno smazat.',
    '',
    'PODKLADY',
    ...podklady.map((p) => `${bezPripony(p.jmeno).padEnd(sirka)}${p.popis}`),
    'Podrobnější ortofoto (12,5 cm), starší snímky a další data stáhneš na https://omapa.cz/stahovacpodkladu/',
    '',
    'ZDROJE, uveď je i u mapy, která z podkladů vznikne',
    'Ortofoto, DMR 5G, DMP OK, ZABAGED, RÚIAN a katastr: © ČÚZK, https://cuzk.gov.cz/,',
    '  licence CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/deed.cs), upraveno',
    ...(zdrojeDtm.length ? [`Digitální technická mapa: kraje ČR a ČÚZK (${zdrojeDtm.map((z) => `${z.nazev} k ${z.datum}`).join(', ')})`] : []),
    'Mapa: © přispěvatelé OpenStreetMap, licence ODbL (https://www.openstreetmap.org/copyright)',
    'Sada symbolů: omapa.cz podle ISSprOM 2019-2 (IOF)',
    '',
  ].join('\r\n');
}

/**
 * @param {object} p
 * @param {string} p.omap – hotová mapa s embargem
 * @param {string} p.slozka – rozbalený výstup Stahovače
 * @param {string} p.nazev – název embarga
 * @param {string} p.jmeno – jméno složky a map v ZIPu
 * @param {string} p.datum
 * @param {number} p.interval – interval vrstevnic v mapě (m)
 * @param {Uint8Array} p.ocd – samostatná mapa pro OCAD, doplní se jí výšky vrstevnic
 * @param {Array<{nazev: string, datum: string}>} [p.zdrojeDtm]
 * @param {Function} p.omapNaOcd – převod z omapa.cz
 * @param {Function} p.JSZip
 * @param {(zprava: string) => void} p.varovani
 * @returns {Promise<Uint8Array>} ZIP
 */
export async function sestavBalicek({ omap, slozka, nazev, jmeno, datum, interval, ocd: samostatna, zdrojeDtm = [], omapNaOcd, JSZip, varovani }) {
  const podklady = await nactiPodklady(path.join(slozka, 'podklady'));
  const vysky = await prectiVysky(path.join(slozka, 'podklady'));
  const { otisk } = umisteni(omap);
  const soubory = [];
  for (const { jmeno: soubor, data, svet, obrazek } of podklady) {
    soubory.push({ cesta: soubor, data });
    if (svet) soubory.push({ cesta: svet.jmeno, data: svet.data });
    if (obrazek) continue;
    const text = data.toString();
    if (umisteni(text).otisk !== otisk) throw new Error(`Podklad ${soubor} má jiné umístění než mapa.`);
    const prevedeny = naOcad2018(await omapNaOcd(text, { varovani }));
    if (soubor === 'vrstevnice_pomocne.omap') doplnVyskyPomocnych(prevedeny, vysky);
    soubory.push({ cesta: `${bezPripony(soubor)}.ocd`, data: prevedeny });
  }
  const mapa = pripojPodklady(omap, podklady);
  const ocd = naOcad2018(await omapNaOcd(mapa, { soubory, varovani }));
  for (const soubor of [ocd, samostatna]) {
    const { bezVysky } = doplnVysky(soubor, vysky, interval);
    if (bezVysky) varovani(`vrstevnic bez nadmořské výšky: ${bezVysky}`);
  }

  const zip = new JSZip();
  const obsah = zip.folder(jmeno);
  obsah.file('CTI_ME.txt', `\ufeff${ctiMe({ nazev, jmeno, datum, podklady, zdrojeDtm })}`);
  obsah.file(`${jmeno}.omap`, mapa);
  obsah.file(`${jmeno}.ocd`, ocd);
  // Obrázky už zkomprimované jsou.
  for (const { cesta, data } of soubory) obsah.file(cesta, data, { compression: /\.(jpg|png)$/.test(cesta) ? 'STORE' : 'DEFLATE' });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}
