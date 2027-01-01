/**
 * Lesní mapa ISOM pro embargo. Stahovač podkladů z omapa.cz dá vyhlazené vrstevnice, cesty, vodu, porost a budovy
 * doplní ZABAGED a dostanou mapové symboly. Paseky a mladý porost určí výška porostu (porost.mjs).
 * Srázy (srazy.mjs), skály (skaly.mjs) a drobné objekty (doplnky.mjs) ověří nebo natočí výškopis, mezery mezi značkami
 * podle mapového klíče hlídá rozestupy.mjs, další pravidla klíče klic.mjs a plochy.mjs, kupky a rýhy hledá tvary.mjs.
 * Území větší než limit Stahovače se rozdělí na díly a vrstevnice se spojí.
 *
 * Moduly omapa.cz, které se tu používají přímo, se můžou změnit. Pak mapa nevznikne a na webu zůstane předchozí.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pockej } from 'node:timers/promises';
import { VRSTVY_NAVIC, doplnky, natoc, pripravNatoceni } from './doplnky.mjs';
import { odsunSrazy, prerusVrstevnice } from './kresba.mjs';
import { hranicePrivatu, pasyVPrivatu, poleUCest, sirokyPas } from './plochy.mjs';
import { porostVLese } from './porost.mjs';
import { bezKratkychCest, bezSoubehuVedeni, bezVrstevnicVeVode, pruchody, spadovky } from './klic.mjs';
import { nejmensi, rozestup, rozestupBodu, uvolniHnedeBody } from './rozestupy.mjs';
import { skalniHrany } from './skaly.mjs';
import { jamy, upravSrazy, vyskopis } from './srazy.mjs';
import { maleTvary } from './tvary.mjs';

const MAX_DIL = 4990; // m, Stahovač dovolí 5000 i s okrajem
const OKRAJ_STAHOVACE = 50; // m, přidá si ho sám na každou stranu
const PREKRYV = 100; // m mezi sousedními díly
const MAX_MEZERA = 1.5; // m, na kterou se na švu ještě spojí konce stejné vrstevnice
const NA_SVU = 0.02;

const ZABAGED = 'https://ags.cuzk.cz/arcgis/rest/services/ZABAGED_POLOHOPIS/MapServer';
const NA_DOTAZ = 1000;
const LES = 'les'; // do mapy se nekreslí, les je bílý, jen se v něm hledají paseky a mladý porost

const SRAZ = '104';
const CHATY = ['312', '316']; // chatová kolonie a zahrádkářská osada, mapaři je kreslí jako zakázané

/** Vrstvy ZABAGED podle názvu, čísla se můžou změnit. Symbol je kód ISOM, nebo funkce, která ho určí z atributů. */
const VRSTVY = {
  'Trvalý travní porost': '401',
  'Udržovaná zeleň': '401',
  'Orná půda a ostatní dále nespecifikované plochy': (a) => (a.typ_pudy_k === 'OSN' ? '403' : '412'),
  'Ovocný sad, zahrada': (a) => (a.typ_pudy_k === 'ZA' ? '520' : '413'),
  Vinice: '414',
  'Areál účelové zástavby': (a) => (CHATY.includes(a.typzast_k) ? '520' : '403'), // leží pod ostatními plochami, bez něj by dvory vypadaly jako les
  'Ostatní plocha v sídlech': '520',
  Hřbitov: '520',
  'Lesní půda se stromy': LES,
  'Lesní půda s křovinatým porostem': '406',
  Skládka: '403',
  'Povrchová těžba, lom': '403',
  'Bažina, močál': '308',
  'Vodní plocha': '301',
  'Parkoviště, odpočívka': '501',
  'Budova jednotlivá nebo blok budov (plocha)': '521',
  'Kůlna, skleník, fóliovník, přístřešek': '522',
  'Silnice, dálnice': '503',
  'Silnice neevidovaná': '503',
  Ulice: (a) => (a.typulice_k === '025' ? '505' : '503'),
  Cesta: (a) => (a.typcesty_k === '026' ? '504' : '505'),
  Pěšina: '506',
  'Stupeň, sráz': SRAZ,
  'Lesní průsek': '508',
  'Železniční trať': '509',
  'Železniční vlečka': '509',
  'Elektrické vedení': '510',
  'Vodní tok': (a) => (!/povrchov/.test(a.typtoku_p) ? null : a.vydattok_k === '006' ? '306' : '305'),
  Zeď: '513.1',
  'Osamělý balvan, skála, skalní suk': '204',
  'Skupina balvanů (bod)': '207',
  'Významný nebo osamělý strom, lesík': '417',
  'Kříž, sloup kulturního významu': '526',
  'Mohyla, pomník, náhrobek': '526',
};

/** Rozdělí jeden směr území. Vrátí začátek, konec a švy; přesah kolem embarga je menší, když by si vynutil další díl. */
function rozdel(od, po, presah) {
  const delka = po - od;
  const n = delka <= MAX_DIL ? 1 : Math.ceil(delka / (MAX_DIL - PREKRYV));
  const nejvic = n === 1 ? MAX_DIL : n * (MAX_DIL - PREKRYV);
  const kraj = Math.min(presah, (nejvic - delka) / 2);
  const [a, b] = [Math.floor(od - kraj), Math.ceil(po + kraj)];
  return Array.from({ length: n + 1 }, (_, i) => Math.round(a + ((b - a) * i) / n));
}

/** Území mapy v S-JTSK a díly, které Stahovač zvládne najednou. */
export function rozvrhni(bodySJTSK, presah) {
  const [xs, ys] = [bodySJTSK.map((b) => b[0]), bodySJTSK.map((b) => b[1])];
  const x = rozdel(Math.min(...xs), Math.max(...xs), presah);
  const y = rozdel(Math.min(...ys), Math.max(...ys), presah);
  const o = { minX: x[0], maxX: x.at(-1), minY: y[0], maxY: y.at(-1) };
  const dily = [];
  for (let i = 0; i + 1 < x.length; i++) {
    for (let k = 0; k + 1 < y.length; k++) dily.push({ minX: x[i], maxX: x[i + 1], minY: y[k], maxY: y[k + 1] });
  }
  return { o, dily, svy: { x: x.slice(1, -1), y: y.slice(1, -1) } };
}

/** Obrys, který se má zadat Stahovači, aby díl i s překryvem vyšel přesně. */
function zadaniDilu(dil, o) {
  const hrana = (h, kraj, smer) => (h === kraj ? h : h + (smer * PREKRYV) / 2) - smer * OKRAJ_STAHOVACE;
  const [x1, x2] = [hrana(dil.minX, o.minX, -1), hrana(dil.maxX, o.maxX, 1)];
  const [y1, y2] = [hrana(dil.minY, o.minY, -1), hrana(dil.maxY, o.maxY, 1)];
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
}

/** Vrstevnice ze shapefilu Stahovače: { vyska, body: [x1, y1, …] } v S-JTSK. */
async function ctiVrstevnice(zaklad) {
  const [shp, dbf] = await Promise.all([readFile(`${zaklad}.shp`), readFile(`${zaklad}.dbf`)]);
  const [hlavicka, delkaZaznamu] = [dbf.readUInt16LE(8), dbf.readUInt16LE(10)];
  const cary = [];
  for (let p = 100, i = 0; p < shp.length; i++) {
    const obsah = p + 8;
    const [casti, bodu] = [shp.readInt32LE(obsah + 36), shp.readInt32LE(obsah + 40)];
    if (shp.readInt32LE(obsah) !== 3 || casti !== 1) throw new Error('Vrstevnice Stahovače mají nečekaný tvar.');
    const zacatek = obsah + 44 + 4 * casti;
    const body = Array.from({ length: 2 * bodu }, (_, k) => shp.readDoubleLE(zacatek + 8 * k));
    const vyska = Number(dbf.toString('latin1', hlavicka + i * delkaZaznamu + 1, hlavicka + (i + 1) * delkaZaznamu).trim());
    if (!Number.isFinite(vyska)) throw new Error('Vrstevnice Stahovače nemají výšku.');
    cary.push({ vyska, body });
    p = obsah + shp.readInt32BE(p + 4) * 2;
  }
  return cary;
}

/** Ořízne vrstevnice dílů na švech a spojí konce, které na sebe navazují. */
export function spojVrstevnice(podleDilu, dily, svy, orizniCaru) {
  const naSvu = (x, y) => svy.x.some((s) => Math.abs(s - x) < NA_SVU) || svy.y.some((s) => Math.abs(s - y) < NA_SVU);
  const bod = (b) => b.every((h, i) => Math.abs(h - b[i % 2]) < 1e-6); // čára se švu jen dotkla
  const casti = podleDilu.flatMap((cary, dil) => cary.flatMap(({ vyska, body }) => orizniCaru(body, dily[dil])
    .filter((b) => !bod(b)).map((b) => ({ dil, vyska, body: b, puvodni: body, konce: [null, null] }))));

  const konce = casti.flatMap((c) => [[c.body[0], c.body[1]], c.body.slice(-2)].map(([x, y], strana) => ({ c, strana, x, y, svuj: naSvu(x, y) })));
  const podleVysky = new Map();
  for (const k of konce) {
    if (!podleVysky.has(k.c.vyska)) podleVysky.set(k.c.vyska, []);
    podleVysky.get(k.c.vyska).push(k);
  }
  const pary = [];
  for (const skupina of podleVysky.values()) {
    for (let i = 0; i < skupina.length; i++) {
      for (let j = i + 1; j < skupina.length; j++) {
        const [a, b] = [skupina[i], skupina[j]];
        const mezera = Math.hypot(a.x - b.x, a.y - b.y);
        const presSev = a.svuj && b.svuj && a.c.dil !== b.c.dil && mezera <= MAX_MEZERA;
        const uzavreni = a.c.puvodni === b.c.puvodni && mezera < 1e-6; // uzavřená vrstevnice rozříznutá i ve svém začátku
        if (presSev || uzavreni) pary.push({ a, b, mezera });
      }
    }
  }
  pary.sort((p, q) => p.mezera - q.mezera);
  let maxMezera = 0;
  for (const { a, b, mezera } of pary) {
    if (a.c.konce[a.strana] || b.c.konce[b.strana]) continue;
    a.c.konce[a.strana] = b;
    b.c.konce[b.strana] = a;
    maxMezera = Math.max(maxMezera, mezera);
  }
  const volne = konce.filter((k) => k.svuj && !k.c.konce[k.strana]).length;

  const pouzite = new Set();
  const projdi = (prvni, od) => {
    const body = [];
    let [cast, strana] = [prvni, od];
    for (;;) {
      pouzite.add(cast);
      const kus = [];
      for (let i = 0; i < cast.body.length; i += 2) kus.push([cast.body[i], cast.body[i + 1]]);
      if (strana) kus.reverse();
      if (body.length) {
        const [konec, zacatek] = [body.at(-1), kus.shift()];
        body[body.length - 1] = [(konec[0] + zacatek[0]) / 2, (konec[1] + zacatek[1]) / 2];
      }
      body.push(...kus);
      const dalsi = cast.konce[1 - strana];
      if (!dalsi || pouzite.has(dalsi.c)) {
        if (dalsi) body.push(body[0]); // kruh
        return body.flat();
      }
      [cast, strana] = [dalsi.c, dalsi.strana];
    }
  };
  const cary = [];
  for (const jenKruhy of [false, true]) {
    for (const c of casti) {
      if (pouzite.has(c)) continue;
      const od = c.konce[0] ? 1 : 0;
      if (!jenKruhy && c.konce[od]) continue; // prostřední kus, dojde se k němu od konce
      cary.push({ vyska: c.vyska, body: projdi(c, jenKruhy ? 0 : od) });
    }
  }
  const naSvech = konce.filter((k) => k.svuj).length;
  return { cary, naSvech, volne, maxMezera };
}

async function stahni(adresa, zpracuj) {
  for (let pokus = 0; ; pokus++) {
    try {
      const r = await fetch(adresa, { headers: { 'User-Agent': 'EmbargaBot/1.0' }, signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await zpracuj(r);
    } catch (chyba) {
      if (pokus >= 2) throw new Error(`${new URL(adresa).pathname.split('/').at(-3)}: ${chyba.message}`);
      await pockej(5000 * (pokus + 1) ** 2);
    }
  }
}

const dotaz = (adresa) => stahni(adresa, async (r) => {
  const data = await r.json();
  if (data.error) throw new Error(data.error.message);
  return data;
});

/** Prvky ze ZABAGED s mapovými symboly, oříznuté na území. Vrstvy se stahují po jedné. */
async function prvkyZabaged(o, { orizniCaru, orizniObrys }, vrstvy = VRSTVY) {
  const { layers } = await dotaz(`${ZABAGED}?f=json`);
  const cisla = new Map(layers.map((v) => [v.name, v.id]));
  const chybi = Object.keys(vrstvy).filter((nazev) => !cisla.has(nazev));
  if (chybi.length) throw new Error(`ZABAGED nemá vrstvu ${chybi.join(', ')}.`);

  const prvky = [];
  for (const [nazev, symbol] of Object.entries(vrstvy)) {
    for (let od = 0; ; od += NA_DOTAZ) {
      const { features = [], exceededTransferLimit } = await dotaz(`${ZABAGED}/${cisla.get(nazev)}/query?${new URLSearchParams({
        where: '1=1', geometry: `${o.minX},${o.minY},${o.maxX},${o.maxY}`, geometryType: 'esriGeometryEnvelope',
        inSR: '5514', outSR: '5514', spatialRel: 'esriSpatialRelIntersects', outFields: '*', orderByFields: 'OBJECTID',
        returnGeometry: 'true', geometryPrecision: '2', resultOffset: String(od), resultRecordCount: String(NA_DOTAZ), f: 'json',
      })}`);
      for (const { geometry: g, attributes } of features) {
        const kod = typeof symbol === 'function' ? symbol(attributes) : symbol;
        if (!g || !kod) continue;
        prvky.push(...plochy(g.rings || [], kod, o, orizniObrys));
        for (const cara of g.paths || []) {
          for (const body of orizniCaru(cara.flat(), o)) prvky.push({ typ: 'cara', kod, body, uzavrena: jeUzavrena(body) });
        }
        if (g.x >= o.minX && g.x <= o.maxX && g.y >= o.minY && g.y <= o.maxY) prvky.push({ typ: 'bod', kod, x: g.x, y: g.y });
      }
      if (!exceededTransferLimit) break;
    }
    await pockej(200);
  }
  return prvky;
}

/** Obrysy z ArcGIS: vnější jdou po směru hodinových ručiček, za nimi jejich díry proti směru. */
function plochy(obrysy, kod, o, orizniObrys) {
  const vysledek = [];
  let plocha = null;
  for (const obrys of obrysy) {
    const obsah = obrys.reduce((s, [x, y], i) => {
      const [x2, y2] = obrys[(i + 1) % obrys.length];
      return s + x * y2 - x2 * y;
    }, 0);
    const body = orizniObrys(obrys.flat().slice(0, -2), o);
    if (obsah < 0 || !plocha) {
      plocha = { typ: 'plocha', kod, obrysy: body ? [body] : [] };
      if (body) vysledek.push(plocha);
    } else if (body && plocha.obrysy.length) plocha.obrysy.push(body);
  }
  return vysledek;
}

const jeUzavrena = (b) => b.length >= 8 && Math.hypot(b[0] - b.at(-2), b[1] - b.at(-1)) < NA_SVU;

/**
 * @param {{ nazev, obrys, interval, meritko }} zadani
 * @param {{ omapa: string, slozka: string, zOmapy: Function, spust: Function, pauza: number, presah: number, datum: string }} p
 *   spust(volby, jmeno) spustí příkaz omapa a vrátí jeho výsledek
 * @returns {Promise<object>} výsledek ve stejném tvaru jako příkaz omapa: stav, soubory, obrazky
 */
export async function vytvorLesniMapu(zadani, { omapa, slozka, zOmapy, spust, pauza, presah, datum }) {
  const { nazev, obrys, interval, meritko } = zadani;
  const { doSJTSK, doWGS84 } = await zOmapy('js/oblast/prevod.js');
  const orez = await zOmapy('js/analyza/orez.js');
  const { vytvorGeoreferenci } = await zOmapy('js/omap/georeference.js');
  const { nactiModel } = await zOmapy('js/omap/deklinace.js');
  const { sestavOmap } = await zOmapy('js/omap/sestaveni.js');
  const { prvkyTiraze, pripravTiraz } = await zOmapy('js/omap/tiraz.js');
  const { nactiTiff } = await zOmapy('js/zdroje/tiff.js');
  const { obrazekMapy } = await zOmapy('js/sprintovka/obrazek.js');
  const { DISCIPLINY } = await zOmapy('js/konfigurace.js');

  const { o, dily, svy } = rozvrhni(obrys.map((b) => doSJTSK(...b)), presah);
  const vrstevnice = [];
  for (const [i, dil] of dily.entries()) {
    if (i) await pockej(pauza);
    const uzemi = zadaniDilu(dil, o).map((b) => doWGS84(...b).map((c) => c.toFixed(8)).join(',')).join(';');
    const vysledek = await spust(['stahovac', '--uzemi', uzemi, '--typ', 'les', '--meritko', String(meritko),
      '--interval', String(interval), '--jen', 'vrstevnice', '--rozbalit', '--nazev', `dil${i + 1}`], `dil${i + 1}`);
    if (vysledek.stav !== 'hotovo') return vysledek;
    vrstevnice.push(await ctiVrstevnice(path.join(vysledek.soubory[0], 'podklady/vrstevnice_mapa')));
  }
  const spojene = spojVrstevnice(vrstevnice, dily, svy, orez.orizniCaru);
  if (dily.length > 1) {
    console.error(`Spojeno z ${dily.length} dílů: ${spojene.naSvech} konců na švech, ${spojene.volne} volných, `
      + `největší mezera ${spojene.maxMezera.toFixed(2)} m`);
    if (spojene.volne > Math.max(4, spojene.naSvech * 0.05)) throw new Error('Vrstevnice dílů na sebe nenavazují.');
  }

  const krivka = (0.15 * meritko) / 1000; // stejné vyhlazení jako ve Stahovači
  const d = DISCIPLINY.les;
  const prvky = await prvkyZabaged(o, orez);
  let navic = [];
  try {
    navic = await prvkyZabaged(o, orez, VRSTVY_NAVIC);
  } catch (chyba) {
    console.error(`::warning::${nazev}: mapa je bez skal, stromořadí a drobných objektů (${chyba.message})`);
  }
  let vrstevniceMapy = spojene.cary.map(({ vyska, body }) => {
      const poradi = vyska / (interval * d.zesilenaKazda);
      const zesilena = Math.abs(poradi - Math.round(poradi)) < 1e-6;
      return { typ: 'cara', kod: zesilena ? d.symbolZesilene : d.symbolVrstevnice, body, uzavrena: jeUzavrena(body), krivka };
  });

  const les = prvky.filter((p) => p.kod === LES).map((p) => p.obrysy);
  const mensi = nejmensi([...prvky.filter((p) => p.kod !== LES && p.kod !== SRAZ), ...bezVrstevnicVeVode(vrstevniceMapy, prvky, o)]);
  const jeVrstevnice = (p) => p.kod === d.symbolVrstevnice || p.kod === d.symbolZesilene;
  const cary = (...kody) => doMapy.filter((p) => p.typ === 'cara' && kody.includes(p.kod));
  const CESTY = ['503', '504', '505', '506', '509'];
  const sitCest = bezKratkychCest(mensi.prvky.filter((p) => !jeVrstevnice(p)), o);
  const vedeni = bezSoubehuVedeni(sitCest.prvky);
  const budovy = pruchody(vedeni.prvky, o);
  let doMapy = budovy.prvky;
  const voda = rozestup(cary('305', '306'), cary(...CESTY), { o, max: 6, drzKonce: true });
  doMapy = [...doMapy.filter((p) => !(p.typ === 'cara' && ['305', '306'].includes(p.kod))), ...voda.cary];
  const stahniRastr = (adresa) => stahni(adresa, async (r) => {
    if (!/tiff/.test(r.headers.get('content-type'))) throw new Error('služba nevrátila rastr');
    return r.arrayBuffer();
  });
  let vyska = null;
  try {
    vyska = await vyskopis(o, { nactiTiff, stahni: stahniRastr });
  } catch (chyba) {
    console.error(`::warning::${nazev}: srázy nejsou ověřené podle výškopisu (${chyba.message})`);
  }
  const overene = upravSrazy(prvky.filter((p) => p.kod === SRAZ), vyska, meritko);
  const rozdelene = jamy(overene.srazy);
  const odsunute = odsunSrazy(rozdelene.srazy, cary(...CESTY, '305', '306', '513.1'));
  const skalnata = navic.filter((p) => p.kod === 'skaly').map((p) => p.obrysy);
  const skaly = upravSrazy(vyska ? skalniHrany(skalnata, vyska, o) : [], vyska, meritko);
  const tvary = maleTvary({
    mapa: [...doMapy, ...prvky.filter((p) => p.kod === '521')], srazy: [...odsunute.srazy, ...skaly.srazy],
    vrstevnice: mensi.prvky.filter(jeVrstevnice), jamy: rozdelene.jamy, vyhnout: navic.filter((p) => p.kod === 'zricenina' && p.obrysy), vyska, o,
  });
  const rozestoupene = rozestup([...mensi.prvky.filter(jeVrstevnice), ...tvary.krouzky.map((k) => ({ ...k, krivka }))], [...tvary.ryhy, ...cary(...CESTY, '305', '306', '508', '510', '513.1')], { o, max: 6.5, vzajemne: true, skaly: skaly.srazy });
  const hrany = [...odsunute.srazy, ...rozestoupene.skaly, ...tvary.ryhy];
  const prerusene = prerusVrstevnice(rozestoupene.cary, [...odsunute.srazy, ...tvary.ryhy]);
  vrstevniceMapy = prerusene.vrstevnice;
  const hranice = hranicePrivatu(doMapy, o);
  const dalsi = doplnky(navic, { mapa: [...doMapy, ...prvky.filter((p) => p.kod === '521')], les, srazy: hrany, vyska, o });
  const body = rozestupBodu([...doMapy, ...hranice.cary, ...dalsi.prvky, ...rozdelene.jamy, ...tvary.body, ...hrany, ...vrstevniceMapy]);
  const volne = uvolniHnedeBody(body.prvky);
  const spady = spadovky(vrstevniceMapy, vyska);
  const pasy = pasyVPrivatu(volne.prvky, o);
  const pole = poleUCest(volne.prvky, o);
  doMapy = [...pole.prvky, ...pasy.pasy, ...spady];
  console.error(`Plochy u cest: bílých pásů ${pasy.pasy.length} (${pasy.metru} m), hranic privátů ${hranice.cary.length} (${hranice.metru} m), pole ${JSON.stringify(pole.souhrn)}`);
  console.error(`Malé tvary: ${JSON.stringify(tvary.souhrn)}, vrstevnic přerušeno u značek ${volne.preruseno}, spádovek ${spady.length}; krátkých cest ${sitCest.vynechano}, souběh vedení ${JSON.stringify(vedeni.souhrn)}, budovy ${JSON.stringify(budovy.souhrn)}`);
  console.error(`Čitelnost: nejmenší rozměry ${JSON.stringify(mensi.souhrn)}, voda ${JSON.stringify(voda.souhrn)}, vrstevnice ${JSON.stringify(rozestoupene.souhrn)}, body ${JSON.stringify(body.souhrn)}`);
  console.error(`Srázy: ${JSON.stringify(overene.souhrn)} ${JSON.stringify(odsunute.souhrn)}, vrstevnice ${JSON.stringify(prerusene.souhrn)}, skály ${JSON.stringify(skaly.souhrn)}, jámy ${rozdelene.jamy.length}, navíc ${JSON.stringify(dalsi.souhrn)}`);
  let porost = true;
  try {
    const plochyVLese = await porostVLese(o, les, prvky.filter((p) => p.kod === '520').map((p) => p.obrysy), {
      nactiTiff,
      stahni: stahniRastr,
    });
    doMapy.push(...plochyVLese);
    console.error(`Porost v lese: ${plochyVLese.length} ploch`);
  } catch (chyba) {
    porost = false; // mapa je použitelná i bez pasek a mladého porostu
    console.error(`::warning::${nazev}: mapa je bez pasek a mladého porostu (${chyba.message})`);
  }

  await nactiModel();
  const georef = vytvorGeoreferenci(o, meritko);
  const sadaSymbolu = await readFile(path.join(omapa, d.meritka[meritko].sadaSymbolu), 'utf8');
  const tiraz = pripravTiraz(sadaSymbolu);
  doMapy.push(...prvkyTiraze(o, georef, { nazev, meritko, interval, d }, new Set(['mapove', 'zabaged'])));
  const omap = natoc(sestavOmap({
    sadaSymbolu, georef, podklady: [], casti: [{ nazev: 'default layer', prvky: pripravNatoceni(doMapy, georef) }],
    vlastniSymboly: [...tiraz.symboly, sirokyPas(sadaSymbolu)], vlastniBarvy: tiraz.barvy,
  })).replace('Mapoval a kreslil: [doplnit]', 'Vznikla automaticky, v terénu ji nikdo neověřil, není to mapa závodu')
    .replace('Stav: [doplnit]', `Vytvořeno: ${datum}`)
    .replace(/\n[^\n<]*\[doplnit\]/g, '');

  const rohy = [[o.minX, o.minY], [o.maxX, o.minY], [o.maxX, o.maxY], [o.minX, o.maxY]].map((b) => doWGS84(...b));
  const png = await obrazekMapy(omap, {
    format: 'png', obrys: rohy, georef, nazev, meritko, interval, zdroje: 'ČÚZK (DMR 5G, DMP, ZABAGED), CC BY 4.0. Není to mapa závodu.',
  });
  const [souborMapy, souborObrazku] = ['les.omap', 'les.png'].map((s) => path.join(slozka, s));
  await writeFile(souborMapy, omap);
  await writeFile(souborObrazku, Buffer.from(await png.blob.arrayBuffer()));
  return {
    stav: 'hotovo', porost, soubory: [souborMapy, souborObrazku],
    obrazky: [{ soubor: souborObrazku, mapaPx: png.mapa, rohy: png.rohy.map((r) => r.join(',')).join(';') }],
  };
}
