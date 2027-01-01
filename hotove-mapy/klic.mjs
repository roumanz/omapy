/** Další pravidla ISOM 2017-2: spádovky v prohlubních, průchody mezi budovami, nejkratší cesty a vedení podél cest. */
import { Sit, delka, kusy, zahusti } from './kresba.mjs';
import { maskaPloch } from './porost.mjs';

const MM = 15; // m v terénu na 1 mm značky
const PRUCHOD = 0.4 * MM; // nejmenší mezera mezi budovami
const MAX_POSUN_BUDOVY = 4; // m
const DOTYK = 0.3; // m, bližší budovy stojí u sebe
const MIN_CESTA = { 504: 94, 505: 64, 506: 34, 508: 48 }; // m, osamocená cesta musí mít aspoň dvě čárky
const SOUBEH_VEDENI = { vzdalenost: 6, delka: 30 }; // m

/** Hladina rybníka je rovná, uzavřená vrstevnice uvnitř je jen chyba výškopisu. */
export function bezVrstevnicVeVode(vrstevnice, prvky, o) {
  const KROK = 2;
  const m = { minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) };
  const voda = maskaPloch(prvky.filter((p) => p.typ === 'plocha' && p.kod === '301').map((p) => p.obrysy), m);
  return vrstevnice.filter(({ uzavrena, body: b }) => {
    if (!uzavrena) return true;
    let uvnitr = 0;
    for (let i = 0; i < b.length; i += 2) uvnitr += voda[Math.floor((m.maxY - b[i + 1]) / KROK) * m.sirka + Math.floor((b[i] - m.minX) / KROK)] === 1;
    return uvnitr < 0.45 * b.length; // body jsou dvojice, 0,45 je 90 % bodů
  });
}

/** Uzavřené vrstevnice, uvnitř kterých terén klesá, dostanou spádovku dovnitř. */
export function spadovky(vrstevnice, vyska) {
  if (!vyska) return [];
  const vysledek = [];
  for (const v of vrstevnice) {
    if (!v.uzavrena) continue;
    const b = zahusti(v.body, 3);
    const n = b.length / 2 - 1;
    let obsah = 0;
    for (let i = 0; i < n; i++) obsah += b[2 * i] * b[2 * i + 3] - b[2 * i + 2] * b[2 * i + 1];
    const dovnitr = obsah > 0 ? 1 : -1; // proti směru hodinových ručiček leží vnitřek vlevo
    let [soucet, pocet, nej] = [0, 0, null];
    for (let i = 0; i < n; i++) {
      const [a, z] = [(i - 2 + n) % n, (i + 2) % n];
      const [tx, ty] = [b[2 * z] - b[2 * a], b[2 * z + 1] - b[2 * a + 1]];
      const L = Math.hypot(tx, ty);
      if (!L) continue;
      const [nx, ny] = [(-ty / L) * dovnitr, (tx / L) * dovnitr];
      const [x, y] = [b[2 * i], b[2 * i + 1]];
      const pokles = vyska(x - 4 * nx, y - 4 * ny) - vyska(x + 4 * nx, y + 4 * ny);
      if (!Number.isFinite(pokles)) continue;
      soucet += pokles; pocet++;
      if (!nej || pokles > nej.pokles) nej = { x, y, smer: [nx, ny], pokles };
    }
    if (pocet && soucet / pocet > 0) vysledek.push({ typ: 'bod', kod: v.kod === '103' ? '103.1' : '101.1', x: nej.x, y: nej.y, smer: nej.smer });
  }
  return vysledek;
}

/** Cesty, které na nic nenavazují a jsou kratší, než klíč dovoluje, se vynechají. Cesty useknuté okrajem mapy zůstanou. */
export function bezKratkychCest(prvky, o) {
  const cesty = prvky.filter((p) => p.typ === 'cara' && ['503', '504', '505', '506', '508', '509'].includes(p.kod));
  const rodic = cesty.map((_, i) => i);
  const koren = (i) => { let k = i; while (rodic[k] !== k) k = rodic[k] = rodic[rodic[k]]; return k; };
  const sit = new Sit(cesty.map((c, i) => ({ body: c.body, i })));
  const pevne = new Set();
  for (const [i, c] of cesty.entries()) {
    for (const [x, y] of [[c.body[0], c.body[1]], c.body.slice(-2)]) {
      if (Math.min(x - o.minX, o.maxX - x, y - o.minY, o.maxY - y) < 3) pevne.add(i);
      for (const q of sit.okoli(x, y, 2)) if (q.u.c.i !== i) rodic[koren(i)] = koren(q.u.c.i);
    }
  }
  const celkem = new Map();
  const drzi = new Set([...pevne].map(koren));
  for (const [i, c] of cesty.entries()) { const k = koren(i); celkem.set(k, (celkem.get(k) || 0) + delka(c.body)); if (!MIN_CESTA[c.kod]) drzi.add(k); }
  const pryc = new Set(cesty.filter((c, i) => !drzi.has(koren(i)) && celkem.get(koren(i)) < MIN_CESTA[c.kod]));
  return { prvky: prvky.filter((p) => !pryc.has(p)), vynechano: pryc.size };
}

/** Vedení, které vede po cestě, se na tom místě přeruší. Průsek pod vedením se nekreslí, vedení ho ukazuje samo. */
export function bezSoubehuVedeni(prvky) {
  const cary = (...kody) => prvky.filter((p) => p.typ === 'cara' && kody.includes(p.kod));
  const souhrn = { vedeni: 0, pruseky: 0 };
  const orez = (c, sit, pocitadlo) => {
    const b = zahusti(c.body, 3);
    const n = b.length / 2;
    const blizko = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const [a, z] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const [tx, ty] = [b[2 * z] - b[2 * a], b[2 * z + 1] - b[2 * a + 1]];
      const L = Math.hypot(tx, ty) || 1;
      for (const q of sit.okoli(b[2 * i], b[2 * i + 1], SOUBEH_VEDENI.vzdalenost)) if (Math.abs(tx * q.u.tx + ty * q.u.ty) > 0.87 * L) blizko[i] = 1;
    }
    for (let i = 0; i < n;) { // krátký souběh je jen křížení
      let j = i;
      while (j < n && blizko[j] === blizko[i]) j++;
      if (blizko[i] && (j - i) * 3 < SOUBEH_VEDENI.delka) blizko.fill(0, i, j);
      i = j;
    }
    if (!blizko.some(Boolean)) return [c];
    souhrn[pocitadlo]++;
    let i = 0;
    return kusy(b, () => !blizko[i++]).filter((k) => delka(k.body) >= 30).map((k) => ({ ...c, body: k.body, uzavrena: false }));
  };
  const cesty = new Sit(cary('503', '504', '505', '506', '509'));
  const vedeni = cary('510').flatMap((c) => orez(c, cesty, 'vedeni'));
  const podVedenim = new Sit(vedeni);
  const pruseky = cary('508').flatMap((c) => orez(c, podVedenim, 'pruseky'));
  return { prvky: [...prvky.filter((p) => !(p.typ === 'cara' && ['508', '510'].includes(p.kod))), ...pruseky, ...vedeni], souhrn };
}

/** Nejkratší spojnice dvou obrysů: vzdálenost a směr od a k b. */
function spojnice(a, b) {
  let nej = { d: Infinity };
  const zkus = (p, q, znamenko) => {
    for (let i = 0; i < p.length; i += 2) {
      for (let j = 0; j < q.length; j += 2) {
        const k = (j + 2) % q.length;
        const [ux, uy] = [q[k] - q[j], q[k + 1] - q[j + 1]];
        const t = Math.max(0, Math.min(1, ((p[i] - q[j]) * ux + (p[i + 1] - q[j + 1]) * uy) / (ux * ux + uy * uy || 1)));
        const [dx, dy] = [q[j] + t * ux - p[i], q[j + 1] + t * uy - p[i + 1]];
        const d = Math.hypot(dx, dy);
        if (d < nej.d) nej = { d, smer: [(znamenko * dx) / (d || 1), (znamenko * dy) / (d || 1)] };
      }
    }
  };
  zkus(a, b, 1);
  zkus(b, a, -1);
  return nej;
}

const CTVEREC = 0.25 * MM;
const obrys = (p) => (p.typ === 'bod' ? [p.x - CTVEREC, p.y - CTVEREC, p.x + CTVEREC, p.y - CTVEREC, p.x + CTVEREC, p.y + CTVEREC, p.x - CTVEREC, p.y + CTVEREC] : p.obrysy[0]);
const posun = (p, dx, dy) => (p.typ === 'bod' ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p, obrysy: p.obrysy.map((b) => b.map((v, i) => v + (i % 2 ? dy : dx))) });

/** Mezi budovami mimo zahrady má být aspoň 0,4 mm, jinak průchod není poznat. Menší budova se odsune, když je kam. */
export function pruchody(prvky, o) {
  const KROK = 2;
  const m = { minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) };
  const zahrada = maskaPloch(prvky.filter((p) => p.typ === 'plocha' && p.kod === '520').map((p) => p.obrysy), m);
  const budovy = prvky.filter((p) => ((p.typ === 'plocha' && p.kod === '521') || p.kod === '521.1')).map((p) => {
    const b = obrys(p);
    const [xs, ys] = [b.filter((_, i) => !(i % 2)), b.filter((_, i) => i % 2)];
    const [x, y] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    return { p, nove: p, b, x, y, r: Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2, volna: zahrada[Math.floor((m.maxY - y) / KROK) * m.sirka + Math.floor((x - m.minX) / KROK)] !== 1 };
  }).filter((q) => q.volna);
  const cesty = new Sit(prvky.filter((p) => p.typ === 'cara' && ['503', '504', '505', '506', '509'].includes(p.kod)));
  const sousedi = (q) => budovy.filter((s) => s !== q && Math.hypot(s.x - q.x, s.y - q.y) < s.r + q.r + PRUCHOD);
  const tesne = (d) => d > DOTYK && d < PRUCHOD - 0.1;
  const uCesty = (b) => { let d = 20; for (let i = 0; i < b.length; i += 2) d = Math.min(d, cesty.nejbliz(b[i], b[i + 1], 20)?.d ?? 20); return d; };
  const souhrn = { posunuto: 0, tesne: 0 };
  for (const q of [...budovy].sort((s, t) => s.r - t.r)) {
    const kolem = sousedi(q).map((s) => ({ s, ...spojnice(q.b, s.b) }));
    if (kolem.some((k) => k.d <= DOTYK)) continue; // část bloku se neodtrhne
    const blizke = kolem.filter((k) => tesne(k.d));
    if (!blizke.length) continue;
    const [dx, dy] = blizke.reduce((v, k) => [v[0] - k.smer[0] * (PRUCHOD - k.d), v[1] - k.smer[1] * (PRUCHOD - k.d)], [0, 0]);
    if (Math.hypot(dx, dy) > MAX_POSUN_BUDOVY) continue;
    const b = q.b.map((v, i) => v + (i % 2 ? dy : dx));
    if (kolem.some((k) => spojnice(b, k.s.b).d < PRUCHOD - 0.1) || uCesty(b) < Math.min(uCesty(q.b), 5)) continue;
    Object.assign(q, { b, nove: posun(q.p, dx, dy), x: q.x + dx, y: q.y + dy });
    souhrn.posunuto++;
  }
  for (const [i, q] of budovy.entries()) for (const s of budovy.slice(i + 1)) if (Math.hypot(s.x - q.x, s.y - q.y) < s.r + q.r + PRUCHOD && tesne(spojnice(q.b, s.b).d)) souhrn.tesne++;
  const nove = new Map(budovy.map((q) => [q.p, q.nove]));
  return { prvky: prvky.map((p) => nove.get(p) || p), souhrn };
}
