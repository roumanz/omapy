/** Plochy kolem cest: bílý pás pro cestu přes zakázaný prostor a tečky pole, které končí kousek před cestou. */
import { Sit, delka, kusy, zahusti } from './kresba.mjs';
import { maskaPloch, obtahni, obsah, soucetOkna, vyhlad, zjednodus } from './porost.mjs';

const MM = 15; // m v terénu na 1 mm značky
const KROK = 2; // m, mřížka maskaPloch
const POLOVINA = { 503: 0.175 * MM, 504: 0.175 * MM, 505: 0.125 * MM, 506: 0.09 * MM, 509: 0.225 * MM };
const PRESAH = 0.15 * MM; // bílá na každé straně cesty, ISOM 520
const CARA_HRANICE = 0.09 * MM; // polovina šířky
const MIN_PAS = 15; // m, kratší pás ani mezera v něm nejsou vidět
const ODSTUP_TECEK = 0.6 * MM; // od okraje cesty ke kraji tečky
const TECKA = 0.1 * MM; // poloměr
const MIN_POLE = 2025; // m², 3 × 3 mm
const POLOMER = 4; // buněk, užší pruh pole než 18 m zůstane loukou

export const PAS = '520.4'; // 0,55 mm, pro pěšiny
export const SIROKY_PAS = '520.5'; // v sadě není, doplní ho sirokyPas()

const CESTY = Object.keys(POLOVINA).filter((k) => k !== '509');
const mrizka = (o) => ({ minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) });
const plochySKodem = (prvky, kod) => prvky.filter((p) => p.typ === 'plocha' && p.kod === kod);
const naMape = (maska, m) => (x, y) => {
  const [a, b] = [Math.floor((x - m.minX) / KROK), Math.floor((m.maxY - y) / KROK)];
  return a >= 0 && b >= 0 && a < m.sirka && b < m.vyska && maska[b * m.sirka + a] === 1;
};

/** Značka bílého pásu pro silnici a vozovou cestu (0,35 mm + 2 × 0,15 mm), odvozená z pásu pro pěšinu. */
export function sirokyPas(sada) {
  const vzor = sada.match(/<symbol type="2" id="\d+" code="520\.4"[\s\S]*?<\/symbol>/)?.[0];
  const znacka = vzor?.replace(/id="\d+" code="520\.4" name="[^"]*"/, `id="{id}" code="${SIROKY_PAS}" name="Bílý pás pro silnici a vozovou cestu přes 520"`)
    .replace(/<description>[^<]*</, '<description>Bílá 0,65 mm = cesta 0,35 mm + přesah 0,15 mm na každou stranu. ISOM 2017-2 Rev 6, s. 34.<')
    .replace(/line_width="(\d+)"/, (_, w) => `line_width="${Math.round((w * 0.65) / 0.55)}"`);
  if (!/code="520\.5"[\s\S]* line_width="\d+"/.test(znacka)) throw new Error('Sada symbolů má jiný bílý pás 520.4, než se čekalo.');
  return znacka;
}

/** Zakázaný prostor se kolem cesty, která jím prochází, přeruší bílým pásem. Cesta jen po jeho okraji pás nemá. */
export function pasyVPrivatu(prvky, o) {
  const m = mrizka(o);
  const zakaz = naMape(maskaPloch(plochySKodem(prvky, '520').map((p) => p.obrysy), m), m);
  const pasy = [];
  for (const c of prvky) {
    if (c.typ !== 'cara' || !CESTY.includes(c.kod)) continue;
    const b = zahusti(c.body, 3);
    const n = b.length / 2;
    const r = POLOVINA[c.kod] + PRESAH + 1; // těsně za okrajem pásu
    const uvnitr = Array.from({ length: n }, (_, i) => {
      const [a, z] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
      const [tx, ty] = [b[2 * z] - b[2 * a], b[2 * z + 1] - b[2 * a + 1]];
      const L = Math.hypot(tx, ty) || 1;
      const [nx, ny] = [(-ty / L) * r, (tx / L) * r];
      return zakaz(b[2 * i] + nx, b[2 * i + 1] + ny) && zakaz(b[2 * i] - nx, b[2 * i + 1] - ny);
    });
    for (const hodnota of [false, true]) { // nejdřív se zacelí krátké mezery, pak zmizí krátké pásy
      for (let i = 0; i < n;) {
        let j = i;
        while (j < n && uvnitr[j] === uvnitr[i]) j++;
        if (uvnitr[i] === hodnota && (j - i) * 3 < MIN_PAS && (hodnota || (i && j < n))) uvnitr.fill(!hodnota, i, j);
        i = j;
      }
    }
    let i = 0;
    for (const k of kusy(b, () => uvnitr[i++])) pasy.push({ typ: 'cara', kod: POLOVINA[c.kod] > 0.15 * MM ? SIROKY_PAS : PAS, body: k.body, uzavrena: !!(k.cela && c.uzavrena) });
  }
  return { pasy, metru: Math.round(pasy.reduce((s, p) => s + delka(p.body), 0)) };
}

/**
 * Černá hranice zakázaného prostoru. Mezi sousedními pozemky se nekreslí a vynechá se, kde ji nahradí cesta, zeď,
 * budova, břeh nebo okraj zpevněné plochy. Ploty v datech nejsou, hranice je okraj pozemku.
 */
export function hranicePrivatu(prvky, o) {
  const m = mrizka(o);
  const privaty = plochySKodem(prvky, '520');
  const zakaz = naMape(maskaPloch(privaty.map((p) => p.obrysy), m), m);
  const obvody = prvky.filter((p) => p.typ === 'plocha' && ['301', '501', '521', '522'].includes(p.kod))
    .flatMap((p) => p.obrysy.map((b) => ({ kod: p.kod, body: [...b, b[0], b[1]] })));
  const jine = new Sit([...prvky.filter((p) => p.typ === 'cara' && (POLOVINA[p.kod] || p.kod === '513.1')), ...obvody]);
  const nahrazena = (x, y) => {
    for (const q of jine.okoli(x, y, 8)) if (q.d < (POLOVINA[q.u.c.kod] ? POLOVINA[q.u.c.kod] + PRESAH + CARA_HRANICE : 2)) return true;
    return false;
  };
  const cary = privaty.flatMap((p) => p.obrysy).flatMap((b0) => {
    const b = zahusti(bezDvojic([...b0, b0[0], b0[1]]), 3);
    const n = b.length / 2;
    if (n < 4) return [];
    const kreslit = Array.from({ length: n }, (_, i) => {
      const [x, y] = [b[2 * i], b[2 * i + 1]];
      if (Math.min(x - o.minX, o.maxX - x, y - o.minY, o.maxY - y) < 2 || nahrazena(x, y)) return false; // okraj mapy není hranice
      const [a, z] = [i ? i - 1 : n - 2, i < n - 1 ? i + 1 : 1];
      const [tx, ty] = [b[2 * z] - b[2 * a], b[2 * z + 1] - b[2 * a + 1]];
      const L = Math.hypot(tx, ty) || 1;
      const [nx, ny] = [(-ty / L) * 4, (tx / L) * 4];
      return !(zakaz(x + nx, y + ny) && zakaz(x - nx, y - ny));
    });
    let i = 0;
    return kusy(b, () => kreslit[i++], true).filter((k) => k.cela || delka(k.body) >= MIN_PAS)
      .map((k) => ({ typ: 'cara', kod: '520.1', body: k.cela ? k.body : zjednodusCaru(k.body), uzavrena: !!k.cela }));
  });
  return { cary, metru: Math.round(cary.reduce((s, c) => s + delka(c.body), 0)) };
}

/** Vypustí body, které se opakují hned za sebou; v rohu by z nich nešel poznat směr. */
function bezDvojic(b) {
  const v = [b[0], b[1]];
  for (let i = 2; i < b.length; i += 2) if (Math.hypot(b[i] - v.at(-2), b[i + 1] - v.at(-1)) > 0.05) v.push(b[i], b[i + 1]);
  return v;
}

/** Vypustí body na rovných úsecích, které přidalo zahuštění. */
const zjednodusCaru = (b) => b.filter((_, j) => {
  const i = 2 * Math.floor(j / 2);
  if (!i || i >= b.length - 2) return true;
  const [ax, ay, bx, by] = [b[i] - b[i - 2], b[i + 1] - b[i - 1], b[i + 2] - b[i], b[i + 3] - b[i + 1]];
  return Math.abs(ax * by - ay * bx) > 0.01;
});

/** Pole u cesty: žlutá plocha zůstane celá jako louka, tečky skončí kousek před cestou. */
export function poleUCest(prvky, o) {
  const pole = plochySKodem(prvky, '412');
  const souhrn = { poli: pole.length, ploch: 0 };
  if (!pole.length) return { prvky, souhrn };
  const m = mrizka(o);
  const maska = maskaPloch(pole.map((p) => p.obrysy), m);
  for (const c of prvky) {
    if (c.typ !== 'cara' || !POLOVINA[c.kod]) continue;
    const r = POLOVINA[c.kod] + ODSTUP_TECEK + TECKA;
    const b = zahusti(c.body, 1);
    for (let i = 0; i < b.length; i += 2) {
      const [a, z] = [(b[i] - m.minX) / KROK - 0.5, (m.maxY - b[i + 1]) / KROK - 0.5]; // v bodech mřížky
      for (let y = Math.max(0, Math.ceil(z - r / KROK)); y <= Math.min(m.vyska - 1, z + r / KROK); y++) {
        const sire = Math.sqrt(Math.max(0, (r / KROK) ** 2 - (y - z) ** 2));
        for (let x = Math.max(0, Math.ceil(a - sire)); x <= Math.min(m.sirka - 1, a + sire); x++) maska[y * m.sirka + x] = 0;
      }
    }
  }
  const plno = soucetOkna((i) => maska[i], m, POLOMER);
  const jadro = Uint8Array.from(maska, (_, i) => (plno(i) === (2 * POLOMER + 1) ** 2 ? 1 : 0));
  const okoli = soucetOkna((i) => jadro[i], m, POLOMER);
  const tecky = Uint8Array.from(maska, (_, i) => (okoli(i) ? 1 : 0));
  const nove = obtahni(tecky, 1, m).filter((obrysy) => Math.abs(obsah(obrysy[0])) * KROK * KROK >= MIN_POLE).map((obrysy) => ({
    typ: 'plocha', kod: '412.1',
    obrysy: obrysy.map((b) => zjednodus(vyhlad(b.map((h, i) => (i % 2 ? m.maxY - h * KROK : m.minX + h * KROK))), 0.8)).filter((b) => b.length >= 6),
  })).filter((p) => p.obrysy.length);
  souhrn.ploch = nove.length;
  return { prvky: [...prvky.map((p) => (p.typ === 'plocha' && p.kod === '412' ? { ...p, kod: '401' } : p)), ...nove], souhrn };
}
