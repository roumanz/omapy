/**
 * Malé terénní tvary, které se schovají mezi vrstevnice: kupky, prohlubně a rýhy podle výškopisu DMR 5G.
 * Hranice jsou přísné, v lese se radši něco vynechá, než aby mapa ukazovala tvar, který tam není.
 */
import { Sit, delka } from './kresba.mjs';
import { maskaPloch } from './porost.mjs';
import { retez, usecky } from './skaly.mjs';

const KROK = 2; // m, mřížka jako ve srazy.mjs
const PREVYSENI = 1.5; // m, klíč chce aspoň 1 m, nižší tvary se ve výškopisu pletou s rozrytým terénem
const MIRNA = { prevyseni: 0.7, strmost: 0.05, bod: 1 }; // m, plochá kupka: v terénních mapách bývá jako malá uzavřená vrstevnice, značka jen od 1 m
const MAX_BUNEK = 150; // 600 m², větší tvar už mají ukázat vrstevnice
const MAX_DELKA = 36; // m
const MIN_BUNEK = 4;
const STRMOST = 0.15; // výška ku polovině šířky, plošší kupka není v lese zřetelná
const KROUZEK = [18, 11]; // m, větší tvar se kreslí uzavřenou vrstevnicí, menší bodovou značkou
const MAX_KRUH = 80; // m, tvar uvnitř menší uzavřené vrstevnice už v mapě je
const PROTAHLA = 1.8; // poměr stran, od kterého je kupka podlouhlá
const PRIKRE = Math.tan((35 * Math.PI) / 180); // prohlubeň se strmými stěnami je jáma
const RYHA = { hloubka: 1, zarez: 0.7, okraj: 6, delka: 40, mezera: 3, pruh: 8 }; // m, mezera v buňkách

const smery = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Halda indexů s nejvyšší hodnotou navrchu. */
class Halda {
  constructor(hodnota) { this.h = hodnota; this.a = []; }
  get size() { return this.a.length; }
  vloz(i) {
    const { a, h } = this;
    let k = a.push(i) - 1;
    while (k) { const r = (k - 1) >> 1; if (h(a[r]) >= h(i)) break; a[k] = a[r]; k = r; }
    a[k] = i;
  }
  vyjmi() {
    const { a, h } = this;
    const v = a[0];
    const i = a.pop();
    if (a.length) {
      let k = 0;
      for (;;) { let d = 2 * k + 1; if (d >= a.length) break; if (d + 1 < a.length && h(a[d + 1]) > h(a[d])) d++; if (h(a[d]) <= h(i)) break; a[k] = a[d]; k = d; }
      a[k] = i;
    }
    return v;
  }
}

/** Mřížka výšek, mírně vyhlazená proti šumu. */
function mrizka(vyska, o) {
  const [W, H] = [Math.floor((o.maxX - o.minX) / KROK), Math.floor((o.maxY - o.minY) / KROK)];
  const X = (i) => o.minX + ((i % W) + 0.5) * KROK;
  const Y = (i) => o.maxY - (Math.floor(i / W) + 0.5) * KROK;
  const syrove = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) syrove[i] = vyska(X(i) + 0.001, Y(i) - 0.001);
  const z = new Float32Array(W * H).fill(NaN);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    z[i] = (4 * syrove[i] + 2 * (syrove[i - 1] + syrove[i + 1] + syrove[i - W] + syrove[i + W])
      + syrove[i - W - 1] + syrove[i - W + 1] + syrove[i + W - 1] + syrove[i + W + 1]) / 16;
  }
  return { z, W, H, X, Y };
}

/**
 * Vrcholy, které nad sedlem k vyššímu terénu vystupují aspoň o PREVYSENI a vejdou se do malé plochy.
 * Od vrcholu se zaplavuje dolů od nejvyšší buňky, dokud se nenarazí na vyšší místo nebo plocha není moc velká.
 */
function vrcholy({ z, W, X, Y }, znamenko) {
  const v = (i) => znamenko * z[i];
  const nalezy = [];
  for (let i = W + 1; i < z.length - W - 1; i++) {
    if (!smery.every(([a, b]) => { const j = i + b * W + a; return v(j) < v(i) || (v(j) === v(i) && j > i); })) continue;
    const videne = new Set([i]);
    const halda = new Halda(v);
    halda.vloz(i);
    const plocha = [];
    let hladina = v(i);
    for (;;) {
      if (!halda.size) { hladina = NaN; break; }
      const j = halda.vyjmi();
      if (!(v(j) <= v(i))) break; // vyšší soused: hladina je sedlo
      hladina = Math.min(hladina, v(j));
      plocha.push(j);
      if (plocha.length > MAX_BUNEK) break;
      for (const [a, b] of smery) { const k = j + b * W + a; if (!videne.has(k)) { videne.add(k); if (Number.isNaN(z[k])) { hladina = NaN; break; } halda.vloz(k); } }
      if (Number.isNaN(hladina)) break;
    }
    const vyskaTvaru = v(i) - hladina;
    if (!(vyskaTvaru >= (znamenko > 0 ? MIRNA.prevyseni : PREVYSENI))) continue;
    const spodek = v(i) - Math.min(vyskaTvaru, 2) * 0.75;
    const telo = [i]; // jen souvislá plocha kolem vrcholu, ne vyšší svah za sedlem
    const vTele = new Set(telo);
    for (let n = 0; n < telo.length && telo.length <= MAX_BUNEK; n++) for (const [a, b] of smery) { const k = telo[n] + b * W + a; if (v(k) >= spodek && !vTele.has(k)) { vTele.add(k); telo.push(k); } }
    if (telo.length < MIN_BUNEK) continue;
    // hlavní osy tvaru
    const [cx, cy] = [telo.reduce((s, j) => s + X(j), 0) / telo.length, telo.reduce((s, j) => s + Y(j), 0) / telo.length];
    let [xx, yy, xy] = [0, 0, 0];
    for (const j of telo) { const [dx, dy] = [X(j) - cx, Y(j) - cy]; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const uhel = Math.atan2(2 * xy, xx - yy) / 2;
    const rozsah = (u) => { const p = telo.map((j) => (X(j) - cx) * Math.cos(u) + (Y(j) - cy) * Math.sin(u)); return Math.max(...p) - Math.min(...p) + KROK; };
    const [del, sir] = [rozsah(uhel), rozsah(uhel + Math.PI / 2)];
    if (del > MAX_DELKA) continue;
    const sklon = telo.reduce((m, j) => Math.max(m, Math.hypot(z[j + 1] - z[j - 1], z[j + W] - z[j - W]) / (2 * KROK)), 0);
    const strmost = vyskaTvaru / (sir / 2);
    if (znamenko > 0 && strmost < MIRNA.strmost) continue;
    const mirna = znamenko > 0 && (vyskaTvaru < PREVYSENI || strmost < STRMOST);
    nalezy.push({ mirna, bunky: telo, hladina: znamenko * (v(i) - Math.min(vyskaTvaru, 2) * 0.75), x: cx, y: cy, vyska: vyskaTvaru, delka: del, sirka: sir, smer: [Math.cos(uhel), Math.sin(uhel)], sklon });
  }
  return nalezy;
}

/**
 * Úzké žlaby: oba břehy do RYHA.okraj jsou aspoň o RYHA.hloubka výš a dno je zaříznuté pod místo, kde by se potkaly
 * svahy protažené z okolí. Dno obyčejného strmého údolí tak rýha není. Čára jde od horního konce po spádu.
 */
function zlaby({ z, W, H, X, Y }) {
  const r = Math.round(RYHA.okraj / KROK);
  const hloubka = new Float32Array(z.length);
  const DAL = 4; // buněk za okraj, z nich se bere sklon okolního svahu
  const kraj = r + DAL + 1;
  for (let y = kraj; y < H - kraj; y++) for (let x = kraj; x < W - kraj; x++) {
    const i = y * W + x;
    let nej = 0;
    for (const [a, b] of smery.slice(0, 4)) {
      const d = a && b ? Math.round(r * 0.75) : r;
      const krok = b * W + a;
      let [nizsi, patrnyZarez] = [Infinity, Infinity];
      for (const s of [krok, -krok]) {
        let k = 1;
        for (let n = 2; n <= d; n++) if (z[i + n * s] > z[i + k * s]) k = n;
        const hrana = z[i + k * s];
        const sklon = Math.max(0, z[i + (d + DAL) * s] - hrana) / (d + DAL - k);
        nizsi = Math.min(nizsi, hrana - z[i]);
        patrnyZarez = Math.min(patrnyZarez, hrana - sklon * k - z[i]);
      }
      if (patrnyZarez >= RYHA.zarez) nej = Math.max(nej, nizsi);
    }
    hloubka[i] = nej;
  }
  const poradi = [];
  for (let i = 0; i < z.length; i++) if (hloubka[i] >= RYHA.hloubka) poradi.push(i);
  poradi.sort((a, b) => z[b] - z[a]);
  const hotove = new Uint8Array(z.length);
  const obsad = (i) => { for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) hotove[i + b * W + a] = 1; };
  const cary = [];
  for (const od of poradi) {
    if (hotove[od]) continue;
    const c = [od];
    let mimo = 0;
    for (let i = od; ;) {
      let dalsi = -1;
      for (const [a, b] of smery) { // dno nemusí klesat souvisle, v malém hrbolku se jde dnem dál
        const j = i + b * W + a;
        if (c.includes(j) || c.slice(0, -1).some((k) => Math.abs((k % W) - (j % W)) <= 1 && Math.abs(Math.floor(k / W) - Math.floor(j / W)) <= 1)) continue;
        if (z[j] < z[i] + 0.15 && (dalsi < 0 || z[j] < z[dalsi])) dalsi = j;
      }
      if (dalsi < 0 || hotove[dalsi]) break;
      mimo = hloubka[dalsi] >= RYHA.hloubka * 0.8 ? 0 : mimo + 1;
      if (mimo > RYHA.mezera) break;
      c.push(dalsi);
      i = dalsi;
    }
    c.length -= Math.min(mimo, c.length - 1);
    c.forEach(obsad);
    const hlub = c.map((i) => hloubka[i]).sort((a, b) => a - b)[c.length >> 1];
    let body = c.flatMap((i) => [X(i), Y(i)]);
    for (let k = 0; k < 3; k++) body = body.map((v, i) => (i < 2 || i >= body.length - 2 ? v : (body[i - 2] + 2 * v + body[i + 2]) / 4));
    if (delka(body) >= RYHA.delka && hlub >= RYHA.hloubka) cary.push({ body, hloubka: hlub });
  }
  return cary;
}

/**
 * @param mapa prvky mapy (kódy ISOM), @param srazy srázy a skály, @param vrstevnice co už je nakreslené
 * @param jamy značky jam ze srázů, podruhé se nekreslí
 * @param vyhnout místa, kde je nerovnost umělá (zříceniny)
 * @returns {{ body, krouzky, ryhy, souhrn }} body 109 až 112, uzavřené vrstevnice 101 a 103 a rýhy 107
 */
export function maleTvary({ mapa, srazy, vrstevnice, jamy = [], vyhnout = [], vyska, o }) {
  const souhrn = { kupky: 0, podlouhle: 0, kupkyKrouzkem: 0, kupkyPomocnou: 0, prohlubne: 0, jamy: 0, prohlubneKrouzkem: 0, ryhy: 0, metruRyh: 0 };
  const [body, krouzky, ryhy] = [[], [], []];
  if (!vyska) return { body, krouzky, ryhy, souhrn };
  const m = mrizka(vyska, o);
  const zastavba = maskaPloch(mapa.filter((p) => p.typ === 'plocha' && ['520', '301', '501', '521', '522'].includes(p.kod)).map((p) => p.obrysy), { minX: o.minX, maxY: o.maxY, sirka: m.W, vyska: m.H });
  const vZastavbe = (x, y) => zastavba[Math.floor((o.maxY - y) / KROK) * m.W + Math.floor((x - o.minX) / KROK)] === 1;
  const cary = (...kody) => mapa.filter((p) => p.typ === 'cara' && kody.includes(p.kod));
  const budovy = mapa.filter((p) => p.typ === 'plocha' && ['521', '522'].includes(p.kod)).flatMap((p) => p.obrysy.map((body) => ({ body })));
  const umele = new Sit([...cary('503', '504', '505', '506', '509'), ...budovy, ...vyhnout.flatMap((p) => p.obrysy.map((b) => ({ body: b })))]); // násyp, zářez nebo propustek
  const voda = new Sit(cary('305', '306'));
  const hrany = new Sit(srazy);
  const kruhy = vrstevnice.filter((v) => v.uzavrena).map(({ body: b }) => ({ b, x1: mezi(b, 0, Math.min), x2: mezi(b, 0, Math.max), y1: mezi(b, 1, Math.min), y2: mezi(b, 1, Math.max) }))
    .filter((k) => Math.max(k.x2 - k.x1, k.y2 - k.y1) < MAX_KRUH);
  const vKruhu = (x, y) => kruhy.some((k) => x > k.x1 && x < k.x2 && y > k.y1 && y < k.y2 && uvnitr(k.b, x, y));
  const pouzitelne = (x, y, r) => !vZastavbe(x, y) && !umele.nejbliz(x, y, r) && !voda.nejbliz(x, y, r) && !hrany.nejbliz(x, y, 12) && !vKruhu(x, y)
    && !jamy.some((j) => Math.hypot(j.x - x, j.y - y) < 20);

  /** Obrys tvaru jako uzavřená vrstevnice, null když nevyjde jeden kruh. Klíč dovoluje výšku mírně upravit a pomocnými vrstevnicemi šetří. */
  const krouzek = (t) => {
    const ctverce = new Set(t.bunky.flatMap((i) => [i, i - 1, i - m.W, i - m.W - 1]));
    const seznam = [...ctverce].flatMap((i) => usecky(i % m.W, Math.floor(i / m.W), [m.z[i], m.z[i + 1], m.z[i + m.W + 1], m.z[i + m.W]], t.hladina));
    const nej = retez(seznam).sort((a, b) => b.length - a.length)[0];
    if (!nej || nej.length < 8 || Math.hypot(nej[0].x - nej.at(-1).x, nej[0].y - nej.at(-1).y) > 1.5) return null;
    let b = nej.flatMap((p) => [o.minX + (p.x + 0.5) * KROK, o.maxY - (p.y + 0.5) * KROK]);
    for (let k = 0; k < 3; k++) b = b.map((h, i) => (b.at(i - 2) + 2 * h + b[(i + 2) % b.length]) / 4);
    if (Math.max(mezi(b, 0, Math.max) - mezi(b, 0, Math.min), mezi(b, 1, Math.max) - mezi(b, 1, Math.min)) < 0.6 * t.delka) return null; // jen kus tvaru
    return { typ: 'cara', kod: t.mirna ? '103' : '101', body: [...b, b[0], b[1]], uzavrena: true };
  };
  for (const znamenko of [1, -1]) {
    for (const t of vrcholy(m, znamenko)) {
      if (!pouzitelne(t.x, t.y, znamenko > 0 ? 12 : 15)) continue;
      const velky = t.delka >= KROUZEK[0] && t.sirka >= KROUZEK[1] && krouzek(t);
      if (velky) { souhrn[t.mirna ? 'kupkyPomocnou' : znamenko > 0 ? 'kupkyKrouzkem' : 'prohlubneKrouzkem']++; krouzky.push(velky); continue; }
      if (t.mirna && t.vyska < MIRNA.bod) continue;
      const podlouhla = t.delka >= PROTAHLA * t.sirka && t.delka >= 10;
      const [druh, kod] = znamenko > 0 ? (podlouhla ? ['podlouhle', '110'] : ['kupky', '109']) : t.sklon >= PRIKRE ? ['jamy', '112'] : ['prohlubne', '111'];
      souhrn[druh]++;
      body.push({ typ: 'bod', kod, x: t.x, y: t.y, ...(kod === '110' && { smer: t.smer }) });
    }
  }
  for (const r of zlaby(m)) {
    // rýha s potokem nebo cestou už v mapě je, zbytek se ořízne
    let kus = [];
    const uloz = () => {
      if (kus.length >= 4 && delka(kus) >= RYHA.delka) { souhrn.ryhy++; souhrn.metruRyh += Math.round(delka(kus)); ryhy.push({ typ: 'cara', kod: '107', body: kus, uzavrena: false }); }
      kus = [];
    };
    for (let i = 0; i < r.body.length; i += 2) {
      const [x, y] = [r.body[i], r.body[i + 1]];
      if (vZastavbe(x, y) || umele.nejbliz(x, y, RYHA.pruh) || voda.nejbliz(x, y, RYHA.pruh) || hrany.nejbliz(x, y, 10)) uloz(); else kus.push(x, y);
    }
    uloz();
  }
  return { body, krouzky, ryhy, souhrn };
}

const mezi = (b, k, f) => b.reduce((v, h, i) => (i % 2 === k ? f(v, h) : v), f === Math.min ? Infinity : -Infinity);
function uvnitr(b, x, y) {
  let je = false;
  for (let i = 0, j = b.length - 2; i < b.length; j = i, i += 2) {
    if ((b[i + 1] > y) !== (b[j + 1] > y) && x < ((b[j] - b[i]) * (y - b[i + 1])) / (b[j + 1] - b[i + 1]) + b[i]) je = !je;
  }
  return je;
}
