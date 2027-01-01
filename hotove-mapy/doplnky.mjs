/** Skály, stromořadí, prameny, věže a další orientační body ze ZABAGED. Mapa je použitelná i bez nich. */
import { Sit, podelCary, poSvahu } from './kresba.mjs';
import { maskaPloch } from './porost.mjs';

/** Vrstvy ZABAGED navíc → druh prvku. */
export const VRSTVY_NAVIC = {
  'Skalní útvary': 'skaly',
  'Skupina balvanů (linie)': 'balvany',
  'Liniová vegetace': 'stromoradi',
  'Zdroj podzemních vod': (a) => (a.typzdroj_k === 'PS' ? 'pramen' : a.typzdroj_k === 'VR' ? 'studna' : null),
  'Vstup do jeskyně': 'jeskyne',
  'Ústí šachty, štoly': 'jeskyne',
  'Rokle, výmol': 'ryha',
  Bunkr: 'bunkr',
  'Rozvalina, zřícenina': 'zricenina',
  'Věž, věžovitá nástavba': 'vez',
  'Vodojem věžový': 'vez',
  'Těžní věž': 'vez',
  'Tovární komín': 'vez',
  'Větrný mlýn': 'vez',
  'Větrný motor': 'vez',
  'Lávka (bod)': 'lavka',
  'Lanová dráha, lyžařský vlek': 'vlek',
};
const SYMBOL = {
  balvany: '207', stromoradi: '418', pramen: '312', studna: '311', jeskyne: '203.1', ryha: '107',
  bunkr: '521.1', zricenina: '523', vez: '524', lavka: '512.2', vlek: '510',
};
const ROZTEC_STROMU = 30; // m
const ROZTEC_BALVANU = 30;
const KROK = 2; // m, mřížka jako v porost.mjs

/** @param surove prvky s kódem = druhem, @param mapa prvky, které v mapě už jsou (kódy ISOM), @param les obrysy lesa */
export function doplnky(surove, { mapa, les, srazy, vyska, o }) {
  const m = { minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) };
  const maska = (kody) => maskaPloch(mapa.filter((p) => p.typ === 'plocha' && kody.includes(p.kod)).map((p) => p.obrysy), m);
  const v = (ma, x, y) => ma[Math.floor((m.maxY - y) / KROK) * m.sirka + Math.floor((x - m.minX) / KROK)] === 1;
  const [vLese, naBudove, zakaz] = [maskaPloch(les, m), maska(['521', '522']), maska(['520'])];
  const obrysy = (kody) => mapa.filter((p) => p.typ === 'plocha' && kody.includes(p.kod)).flatMap((p) => p.obrysy.map((body) => ({ body })));
  const cary = (kody) => mapa.filter((p) => p.typ === 'cara' && kody.includes(p.kod));
  const [budovy, cesty, voda] = [new Sit(obrysy(['521', '522'])), new Sit(cary(['503', '504', '505', '506', '509'])), new Sit(cary(['305', '306']))];
  const uBudovy = (x, y, r) => v(naBudove, x, y) || Boolean(budovy.nejbliz(x, y, r));
  const hrany = new Sit(srazy);
  const stromy = new Sit([], 20);
  const maStrom = (x, y) => { // řady vedle sebe by se slily
    const k = (a, b) => `${Math.floor(a / 20)},${Math.floor(b / 20)}`;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of stromy.mrizka.get(k(x + a * 20, y + b * 20)) || []) if (Math.hypot(q[0] - x, q[1] - y) < 15) return true;
    if (!stromy.mrizka.has(k(x, y))) stromy.mrizka.set(k(x, y), []);
    stromy.mrizka.get(k(x, y)).push([x, y]);
    return false;
  };
  const vysledek = [];
  const souhrn = {};
  const pridej = (druh, prvek) => { vysledek.push({ kod: SYMBOL[druh], ...prvek }); souhrn[druh] = (souhrn[druh] || 0) + 1; };
  const bod = (druh, x, y, smer) => pridej(druh, { typ: 'bod', x, y, ...(smer && { smer }) });
  for (const p of surove) {
    const d = p.kod;
    if (d === 'skaly') continue; // kreslí skaly.mjs
    if (d === 'stromoradi') {
      for (const [x, y] of podelCary(p.body, ROZTEC_STROMU)) {
        if (v(vLese, x, y) || v(zakaz, x, y) || uBudovy(x, y, 8) || cesty.nejbliz(x, y, 8) || voda.nejbliz(x, y, 6) || hrany.nejbliz(x, y, 13) || maStrom(x, y)) continue;
        bod(d, x, y);
      }
    } else if (d === 'balvany') for (const [x, y] of podelCary(p.body, ROZTEC_BALVANU)) bod(d, x, y);
    else if (d === 'pramen') bod(d, p.x, p.y, poSvahu(p.x, p.y, vyska) || [0, -1]);
    else if (d === 'studna') { if (!v(zakaz, p.x, p.y) && !uBudovy(p.x, p.y, 15)) bod(d, p.x, p.y); }
    else if (d === 'bunkr' || d === 'vez') { if (!uBudovy(p.x, p.y, 3)) bod(d, p.x, p.y); }
    else if (d === 'lavka') {
      const tok = voda.nejbliz(p.x, p.y, 15);
      if (tok) bod(d, p.x, p.y, [-tok.u.ty, tok.u.tx]);
    } else if (d === 'zricenina') {
      const b = p.obrysy[0];
      const [xs, ys] = [b.filter((_, i) => !(i % 2)), b.filter((_, i) => i % 2)];
      const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
      if (Math.min(w, h) >= 12) pridej(d, { typ: 'cara', body: b, uzavrena: true });
      else pridej(d, { typ: 'bod', kod: '523.1', x: Math.min(...xs) + w / 2, y: Math.min(...ys) + h / 2 });
    } else if (p.typ === 'bod') bod(d, p.x, p.y);
    else pridej(d, p.typ === 'plocha' ? { typ: 'plocha', obrysy: p.obrysy } : { typ: 'cara', body: p.body, uzavrena: false });
  }
  return { prvky: vysledek, souhrn };
}

/**
 * Natočení bodových značek. sestavOmap ho neumí, proto jde do mapy jako štítek a tady se přepíše na rotaci.
 * Základní poloha pramene i lávky míří nahoru, rotace je v radiánech proti směru hodinových ručiček.
 */
export function pripravNatoceni(prvky, georef) {
  return prvky.map(({ smer, ...p }) => {
    if (!smer) return p;
    const [a, b] = [georef.doMapy(p.x, p.y), georef.doMapy(p.x + 100 * smer[0], p.y + 100 * smer[1])];
    return { ...p, tagy: { natoceni: (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) - Math.PI / 2).toFixed(4) } };
  });
}
export const natoc = (omap) => omap.replace(/rotation="0"><tags><t k="natoceni">([^<]+)<\/t><\/tags>/g, 'rotation="$1">');