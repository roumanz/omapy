/**
 * Vytvoří hotové mapy ze Sprintovky (omapa.cz) pro platná sprintová embarga a zakreslí do nich obrys embarga.
 *
 *   node hotove-mapy/vytvor.mjs --omapa <složka omapa> --vstup <složka> --vystup <složka> [--jen <číslo embarga>] [--zkouska]
 *
 * Vstup: embarga.json a prehled.json (přehled hotových map z hostingu, napoprvé chybí).
 * Ke každé mapě přidá ZIP s připojenými podklady ze Stahovače. Když se nepovede, mapa se zveřejní bez něj.
 * Výstup: soubory/ k nahrání, nový prehled.json a smazat.txt se jmény souborů, které na hostingu už nemají být.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pockej } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { doplnEmbargo } from './embargo.mjs';
import { naOcad2018 } from './ocad.mjs';
import { VOLBY_STAHOVACE, sestavBalicek } from './podklady.mjs';
import { pripravIntervaly } from './vrstevnice.mjs';

const PRESAH = 200; // m kolem embarga na každou stranu
const MAX_POKUSU = 3; // za měsíc, pak se čeká na nová data
const MAX_MAP = 10; // na jedno spuštění
const PAUZA = 60_000; // ms mezi běhy příkazu, ať se nepřetěžují servery s daty
const PAUZA_OPAKOVANI = 15 * 60_000; // než se znovu zkusí balíček, kterému chyběl některý podklad
const MAX_BALICKU = 3; // pokusy o jeden balíček
const LIMIT_BEHU = 25 * 60_000;
const DEN_NOVYCH_DAT = 3; // kraje vydávají data ke konci měsíce, první dny se na ně čeká
const SIRKA_NAHLEDU = 1600;
const SJTSK = '+proj=krovak +lat_0=49.5 +lon_0=24.8333333333333 +alpha=30.2881397527778 +k=0.9999 +x_0=0 +y_0=0 +ellps=bessel '
  + '+towgs84=570.8,85.7,462.8,4.998,1.587,5.261,3.56 +units=m +no_defs';

const { values: volby } = parseArgs({
  options: {
    omapa: { type: 'string' }, vstup: { type: 'string' }, vystup: { type: 'string' },
    jen: { type: 'string' }, zkouska: { type: 'boolean', default: false }, pauza: { type: 'string' },
  },
});
const slozka = { omapa: path.resolve(volby.omapa), vstup: path.resolve(volby.vstup), vystup: path.resolve(volby.vystup) };
const zOmapy = (cesta) => import(pathToFileURL(path.join(slozka.omapa, cesta)).href);

const { nactiKnihovny } = await zOmapy('prikaz/prostredi.mjs');
nactiKnihovny();
const { omapNaOcd } = await zOmapy('js/ocd/prevod.js');
const { proj4, JSZip } = globalThis;

const ted = new Date();
const dnes = ted.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
const obdobi = new Date(Date.parse(dnes) - (DEN_NOVYCH_DAT - 1) * 86_400_000).toISOString().slice(0, 7);
const znacka = ted.toISOString().slice(0, 16).replace(/\D/g, '');

const json = async (cesta) => JSON.parse(await readFile(cesta, 'utf8'));
const jeSprint = (e) => e.sport === 'sprint' || /sprint/i.test(e.nazev); // stejně to poznává web/app.js
const otiskEmbarga = (e) => createHash('sha256').update(JSON.stringify([e.nazev, e.klub, e.do, e.obrys, e.interval])).digest('hex').slice(0, 12);

/** Obdélník kolem embarga v síti S-JTSK, ve které Sprintovka mapy ořezává. */
function uzemi(obrys) {
  const sit = proj4('EPSG:4326', SJTSK);
  const body = obrys.map((b) => sit.forward([...b]));
  const [xs, ys] = [body.map((b) => b[0]), body.map((b) => b[1])];
  const [x1, x2] = [Math.min(...xs) - PRESAH, Math.max(...xs) + PRESAH];
  const [y1, y2] = [Math.min(...ys) - PRESAH, Math.max(...ys) + PRESAH];
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
    .map((b) => sit.inverse(b).map((c) => c.toFixed(6)).join(',')).join(';');
}

/** Spustí jednu aplikaci příkazu omapa pro území embarga. */
function spustOmapu(aplikace, embargo, volbyAplikace, vystup, zaznamSite) {
  const beh = spawnSync(process.execPath, [
    '--import', new URL('./sit.mjs', import.meta.url).href,
    path.join(slozka.omapa, 'prikaz/omapa.mjs'), aplikace, '--uzemi', uzemi(embargo.obrys),
    '--nazev', embargo.nazev.slice(0, 60), '--interval', String(embargo.interval), ...volbyAplikace, '--vystup', vystup,
    ...(volby.zkouska ? ['--test', 'ano'] : []),
  ], {
    env: { ...process.env, ZAZNAM_SITE: zaznamSite }, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'], timeout: LIMIT_BEHU, maxBuffer: 1 << 26,
  });
  try {
    return JSON.parse(beh.stdout);
  } catch {
    return { stav: 'selhalo', opakovat: true, chyba: beh.error?.message || `příkaz skončil kódem ${beh.status}` };
  }
}

/** Proč příkaz neskončil stavem hotovo. */
async function duvod(vysledek, zaznamSite) {
  const chybi = (vysledek.chybi || []).map((c) => `${c.zdroj} – ${c.text}`);
  return [vysledek.stav, vysledek.chyba, ...chybi, await chybySite(zaznamSite)].filter(Boolean).join(': ');
}

/** Servery, které příkazu neodpověděly, například „ags.cuzk.cz ETIMEDOUT 3×“. */
async function chybySite(zaznamSite) {
  const pocty = new Map();
  for (const radek of (await readFile(zaznamSite, 'utf8').catch(() => '')).split('\n').filter(Boolean)) {
    pocty.set(radek, (pocty.get(radek) || 0) + 1);
  }
  return [...pocty].map(([chyba, pocet]) => `${chyba} ${pocet}×`).join(', ');
}

/** Zmenšený obrázek mapy s obrysem embarga. */
async function nahled(obrazek, obrys) {
  const plny = await createImageBitmap(new Blob([await readFile(obrazek.soubor)]));
  const m = SIRKA_NAHLEDU / plny.width;
  const platno = new OffscreenCanvas(SIRKA_NAHLEDU, Math.round(plny.height * m));
  const c = platno.getContext('2d');
  c.drawImage(plny, 0, 0, platno.width, platno.height);

  // Rohy mapy jdou po řadě vlevo nahoře, vpravo nahoře, vpravo dole, vlevo dole.
  const [a, b, , d] = obrazek.rohy.split(';').map((r) => r.split(',').map(Number));
  const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], d[0] - a[0], d[1] - a[1]];
  const det = ux * vy - uy * vx;
  const mapa = obrazek.mapaPx;
  c.strokeStyle = '#a020f0';
  c.lineWidth = 5;
  c.setLineDash([26, 10]);
  c.beginPath();
  obrys.forEach(([lon, lat], i) => {
    const [x, y] = [lon - a[0], lat - a[1]];
    const bod = [(mapa.x + ((x * vy - y * vx) / det) * mapa.sirka) * m, (mapa.y + ((ux * y - uy * x) / det) * mapa.vyska) * m];
    if (i) c.lineTo(...bod); else c.moveTo(...bod);
  });
  c.closePath();
  c.stroke();
  const jpg = await platno.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return new Uint8Array(await jpg.arrayBuffer());
}

const datumCesky = (d) => d.split('-').reverse().map(Number).join('. ');
const jmenoMapy = (nazev) => ['mapa', ...nazev.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), 'embargo']
  .join('-').slice(0, 80);

/** Stáhne podklady, přidá k mapě ZIP a vrstevnicím v samostatném .ocd doplní výšku. Vrátí null, nebo důvod nezdaru a jestli má smysl to zkusit znovu. */
async function pridejBalicek(embargo, zaznam, pokus) {
  const zaklad = path.join(slozka.vystup, 'rozpracovane', `${embargo.id}-podklady-${pokus}`);
  try {
    const vysledek = spustOmapu('stahovac', embargo, VOLBY_STAHOVACE, zaklad, `${zaklad}-sit.txt`);
    if (vysledek.stav !== 'hotovo') return { duvod: await duvod(vysledek, `${zaklad}-sit.txt`), opakovat: Boolean(vysledek.opakovat) };
    const souborOcd = path.join(slozka.vystup, 'soubory', zaznam.soubory.ocd);
    const ocd = await readFile(souborOcd);
    const zip = await sestavBalicek({
      omap: await readFile(path.join(slozka.vystup, 'soubory', zaznam.soubory.omap), 'utf8'),
      slozka: vysledek.soubory[0], nazev: embargo.nazev, jmeno: jmenoMapy(embargo.nazev), datum: datumCesky(dnes),
      interval: embargo.interval, ocd,
      zdrojeDtm: (vysledek.zdrojeDtm || []).map((z) => ({ nazev: z.nazev, datum: datumCesky(z.datum) })),
      omapNaOcd, JSZip, varovani: (v) => console.error(`${embargo.id}: ${v}`),
    });
    const soubor = `${embargo.id}-${znacka}.zip`;
    await writeFile(path.join(slozka.vystup, 'soubory', soubor), zip);
    await writeFile(souborOcd, ocd);
    zaznam.soubory.zip = soubor;
    zaznam.velikosti.zip = zip.length;
    return null;
  } catch (chyba) {
    return { duvod: chyba.message, opakovat: false };
  } finally {
    await rm(zaklad, { recursive: true, force: true }); // rozbalené podklady mají přes 80 MB
  }
}

/** Doplní embargo a uloží .omap, .ocd a náhled. Vrátí záznam do přehledu. */
async function dokonci(embargo, vysledek) {
  const puvodni = await readFile(vysledek.soubory.find((s) => s.endsWith('.omap')), 'utf8');
  const omap = Buffer.from(doplnEmbargo(puvodni, embargo, proj4));
  const ocd = naOcad2018(await omapNaOcd(omap.toString(), { varovani: (v) => console.error(`${embargo.id}: ${v}`) }));
  const obsah = { omap, ocd, jpg: await nahled(vysledek.obrazky[0], embargo.obrys) };
  const soubory = {};
  const velikosti = {};
  for (const [pripona, data] of Object.entries(obsah)) {
    soubory[pripona] = `${embargo.id}-${znacka}.${pripona}`;
    velikosti[pripona] = data.length;
    await writeFile(path.join(slozka.vystup, 'soubory', soubory[pripona]), data);
  }
  const datumDtm = (vysledek.zdrojeDtm || []).map((z) => z.datum).sort();
  return {
    vytvoreno: dnes, obdobi, otisk: otiskEmbarga(embargo), soubory, velikosti,
    interval: embargo.interval, intervalZdroj: embargo.intervalZdroj,
    dtm: datumDtm[0] || null, podilDtm: vysledek.podilKompletniDtm ?? 0,
  };
}

const { embarga } = await json(path.join(slozka.vstup, 'embarga.json'));
if (!embarga?.length) throw new Error('Seznam embarg je prázdný, radši nic neměním.');
const vynechane = new Set(await json(new URL('./vynechane.json', import.meta.url)));
const stary = await json(path.join(slozka.vstup, 'prehled.json')).catch((chyba) => {
  if (chyba.code !== 'ENOENT') throw chyba;
  return {};
});
const { mapy = {}, pokusy = {} } = stary;
const smazat = [...(stary.kVymazani || [])]; // nahrazené minule, otevřené stránky je mohly ještě potřebovat
const kVymazani = [];
const selhani = [];
const bezBalicku = [];

const platna = embarga.filter((e) => e.do >= dnes && e.obrys.length > 2 && jeSprint(e) && !vynechane.has(e.id));
const platnaId = new Set(platna.map((e) => String(e.id)));
for (const id of Object.keys(mapy).filter((k) => !platnaId.has(k))) {
  smazat.push(...Object.values(mapy[id].soubory));
  delete mapy[id];
}
for (const id of Object.keys(pokusy).filter((k) => !platnaId.has(k))) delete pokusy[id];

// Interval vrstevnic se kontroluje pokaždé, pořadatel ho často zveřejní až krátce před závodem.
let zjistiInterval = null;
for (const e of platna) {
  try {
    zjistiInterval ??= await pripravIntervaly(platna);
    const { interval, zdroj } = await zjistiInterval(e);
    Object.assign(e, { interval, intervalZdroj: zdroj });
  } catch (chyba) {
    // Zdroj neodpověděl: platí, co se zjistilo minule, ať se kvůli výpadku mapa nepředělává.
    console.error(`::warning::${e.id}: interval vrstevnic se nepodařilo zjistit (${chyba.message})`);
    Object.assign(e, { interval: mapy[e.id]?.interval ?? 2, intervalZdroj: mapy[e.id]?.intervalZdroj ?? 'vychozi' });
  }
  console.error(`${e.id} ${e.nazev}: vrstevnice po ${e.interval} m (${e.intervalZdroj})`);
}

const naRade = platna.filter((e) => {
  if (volby.jen) return String(e.id) === volby.jen;
  const [mapa, pokus, otisk] = [mapy[e.id], pokusy[e.id], otiskEmbarga(e)];
  if (mapa?.obdobi === obdobi && mapa.otisk === otisk) return false;
  return !(pokus?.obdobi === obdobi && pokus.otisk === otisk && (pokus.trvale || pokus.pocet >= MAX_POKUSU));
}).slice(0, MAX_MAP);
if (volby.jen && !naRade.length) throw new Error(`Platné sprintové embargo ${volby.jen} v seznamu není.`);

await mkdir(path.join(slozka.vystup, 'soubory'), { recursive: true });
await mkdir(path.join(slozka.vystup, 'rozpracovane'), { recursive: true });
for (const [i, embargo] of naRade.entries()) {
  if (i) await pockej(Number(volby.pauza ?? PAUZA));
  console.error(`\n=== ${embargo.id} ${embargo.nazev} (${i + 1} / ${naRade.length})`);
  const zaznamSite = path.join(slozka.vystup, 'rozpracovane', `${embargo.id}-sit.txt`);
  const vysledek = spustOmapu('sprintovka', embargo, ['--format', 'omap,png'],
    path.join(slozka.vystup, 'rozpracovane', String(embargo.id)), zaznamSite);
  try {
    if (vysledek.stav !== 'hotovo') throw new Error(await duvod(vysledek, zaznamSite));
    const nova = await dokonci(embargo, vysledek);
    if (mapy[embargo.id]) kVymazani.push(...Object.values(mapy[embargo.id].soubory));
    mapy[embargo.id] = nova;
    delete pokusy[embargo.id];
    bezBalicku.push(embargo);
  } catch (chyba) {
    // Neúplná mapa se nezveřejní, na webu zůstane předchozí.
    selhani.push(`${embargo.id} ${embargo.nazev}: ${chyba.message}`);
    const otisk = otiskEmbarga(embargo);
    const minule = pokusy[embargo.id];
    const stejne = minule?.obdobi === obdobi && minule.otisk === otisk;
    pokusy[embargo.id] = {
      obdobi, otisk, pocet: (stejne ? minule.pocet : 0) + 1, trvale: vysledek.stav !== 'hotovo' && !vysledek.opakovat,
    };
  }
}

// Balíčky s podklady až po všech mapách, ať mapy na nich nezávisí. Co se nepovede, zkusí se za čtvrt hodiny znovu.
let cekaji = bezBalicku;
for (let pokus = 1; cekaji.length && pokus <= MAX_BALICKU; pokus++) {
  const znovu = [];
  for (const [i, embargo] of cekaji.entries()) {
    await pockej(Number(volby.pauza ?? (pokus > 1 && !i ? PAUZA_OPAKOVANI : PAUZA)));
    console.error(`\n=== ${embargo.id} ${embargo.nazev}: podklady (${i + 1} / ${cekaji.length}, pokus ${pokus})`);
    const chyba = await pridejBalicek(embargo, mapy[embargo.id], pokus);
    if (!chyba) continue;
    console.error(`::warning::${embargo.id} ${embargo.nazev}: balíček s podklady: ${chyba.duvod.replace(/\s+/g, ' ')}`);
    if (chyba.opakovat) znovu.push(embargo);
  }
  cekaji = znovu;
}

const zmena = naRade.length > 0 || smazat.length > 0;
await writeFile(path.join(slozka.vystup, 'prehled.json'), JSON.stringify({ aktualizovano: ted.toISOString(), mapy, pokusy, kVymazani }));
await writeFile(path.join(slozka.vystup, 'smazat.txt'), smazat.map((s) => `${s}\n`).join(''));
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `zmena=${zmena}\nselhalo=${selhani.length}\n`);
}
selhani.forEach((s) => console.error(`::warning::${s.replace(/\s+/g, ' ')}`));
console.error(`\nNové mapy: ${naRade.length - selhani.length}, nepovedlo se: ${selhani.length}, ke smazání: ${smazat.length}`);
process.exit(0); // knihovny omapy můžou držet otevřená vlákna
