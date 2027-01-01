/**
 * Skalní hrany: ZABAGED dává jen obrys skalnatého místa, hrany se v něm najdou podle výškopisu.
 * Souvislý kus se sklonem nad 40° dostane čáru po vrstevnici uprostřed své výšky, vyšší stěna jich má víc pod sebou.
 */
import { Sit, delka } from './kresba.mjs';
import { maskaPloch } from './porost.mjs';

const KROK = 2; // m, mřížka jako v porost.mjs
const SKLON = Math.tan((40 * Math.PI) / 180);
const MIN_BUNEK = 5; // 20 m²
const ROZESTUP = 9; // m výšky mezi hranami nad sebou
const MIN_ODSTUP = 6; // m mezi osami sousedních hran: čára 3,75 m a mezera 2,25 m
const MIN_DELKA = 9.75; // m, 0,65 mm na mapě
export const SKALA = '202'; // bez zoubků, vrstevnice pod ní vedou dál

/** Úsečky izočáry v jednom čtverci bodů (vlevo nahoře, vpravo nahoře, vpravo dole, vlevo dole), klíč = hrana mřížky. */
export function usecky(x, y, h, hladina) {
  const hrany = [[0, 1, `v${x},${y}`], [1, 2, `s${x + 1},${y}`], [3, 2, `v${x},${y + 1}`], [0, 3, `s${x},${y}`]];
  const pos = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
  const p = [];
  for (const [a, b, klic] of hrany) {
    if ((h[a] > hladina) === (h[b] > hladina)) continue;
    const t = (hladina - h[a]) / (h[b] - h[a]);
    p.push({ klic, x: pos[a][0] + (pos[b][0] - pos[a][0]) * t, y: pos[a][1] + (pos[b][1] - pos[a][1]) * t });
  }
  return p.length === 2 ? [p] : p.length === 4 ? [[p[0], p[1]], [p[2], p[3]]] : [];
}

/** Spojí úsečky do čar. */
export function retez(seznam) {
  const u = new Map();
  for (const [a, b] of seznam) for (const [p, q] of [[a, b], [b, a]]) { if (!u.has(p.klic)) u.set(p.klic, { p, s: [] }); u.get(p.klic).s.push(q.klic); }
  const hotove = new Set();
  const cary = [];
  const projdi = (od) => {
    const c = [];
    for (let k = od; k !== undefined; k = u.get(k).s.find((q) => !hotove.has(q))) { hotove.add(k); c.push(u.get(k).p); }
    cary.push(c);
  };
  for (const [k, { s }] of u) if (s.length === 1 && !hotove.has(k)) projdi(k);
  for (const k of u.keys()) if (!hotove.has(k)) projdi(k);
  return cary;
}

/** @param plochy obrysy skalnatých míst, @param vyska (x, y) → výška. Čáry zatím nejsou otočené po svahu. */
export function skalniHrany(plochy, vyska, o) {
  const m = { minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) };
  const maska = maskaPloch(plochy, m);
  const X = (x) => m.minX + (x + 0.5) * KROK;
  const Y = (y) => m.maxY - (y + 0.5) * KROK;
  const h = (x, y) => vyska(X(x), Y(y));
  const strme = new Set();
  maska.forEach((je, i) => {
    if (!je) return;
    const [x, y] = [i % m.sirka, Math.floor(i / m.sirka)];
    if (Math.hypot(h(x + 1, y) - h(x - 1, y), h(x, y + 1) - h(x, y - 1)) / (2 * KROK) > SKLON) strme.add(i);
  });
  const hrany = [];
  const videne = new Set();
  for (const zacatek of strme) {
    if (videne.has(zacatek)) continue;
    const kus = [zacatek];
    videne.add(zacatek);
    for (let j = 0; j < kus.length; j++) {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const k = kus[j] + a * m.sirka + b;
        if (strme.has(k) && !videne.has(k)) { videne.add(k); kus.push(k); }
      }
    }
    if (kus.length < MIN_BUNEK) continue;
    const vysky = kus.map((i) => h(i % m.sirka, Math.floor(i / m.sirka))).sort((a, b) => a - b);
    const [dole, nahore] = [vysky[Math.floor(vysky.length * 0.05)], vysky[Math.floor(vysky.length * 0.95)]];
    const n = Math.max(1, Math.round((nahore - dole) / ROZESTUP));
    const ctverce = new Set(kus.flatMap((i) => [i, i - 1, i - m.sirka, i - m.sirka - 1]));
    for (let k = 0; k < n; k++) {
      const hladina = dole + ((nahore - dole) * (k + 0.5)) / n;
      const seznam = [...ctverce].flatMap((i) => {
        const [x, y] = [i % m.sirka, Math.floor(i / m.sirka)];
        return usecky(x, y, [h(x, y), h(x + 1, y), h(x + 1, y + 1), h(x, y + 1)], hladina);
      });
      for (const c of retez(seznam)) {
        const body = c.flatMap((p) => [X(p.x), Y(p.y)]);
        if (body.length >= 4 && delka(body) >= MIN_DELKA) hrany.push({ typ: 'cara', kod: SKALA, body, uzavrena: false });
      }
    }
  }
  // hrany natěsno by se slily: zůstane ta delší
  const nechane = [];
  for (const h1 of hrany.sort((a, b) => delka(b.body) - delka(a.body))) {
    const sit = new Sit(nechane);
    const body = h1.body.filter((_, i) => !(i % 2)).map((x, i) => [x, h1.body[2 * i + 1]]);
    if (body.filter(([x, y]) => sit.nejbliz(x, y, MIN_ODSTUP)).length <= body.length * 0.3) nechane.push(h1);
  }
  return nechane;
}