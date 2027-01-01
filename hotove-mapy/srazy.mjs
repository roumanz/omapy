/**
 * Srázy a terénní stupně ze ZABAGED (symbol ISOM 104). Zoubky symbolu jsou vpravo od směru kreslení,
 * proto se čára, která podle výškopisu DMR 5G klesá doleva, otočí. Kde výškopis žádný stupeň neukazuje, sráz se vynechá.
 */
import { delka } from './kresba.mjs';
import { jeVyska } from './porost.mjs';

const DMR = 'https://ags.cuzk.cz/arcgis2/rest/services/dmr5g/ImageServer/exportImage';
const KROK = 2; // m
const PRUH = 500; // řádků na dotaz
const ODSTUP = 5; // m na každou stranu od čáry
export const MIN_PREVYSENI = 0.5; // m na 10 m napříč
const MIN_DELKA_MM = 0.6; // nejkratší kreslený stupeň podle ISOM

/** Výškopis území jako funkce (x, y) → výška, mimo data NaN. */
export async function vyskopis(o, { nactiTiff, stahni }) {
  const [W, H] = [Math.floor((o.maxX - o.minX) / KROK), Math.floor((o.maxY - o.minY) / KROK)];
  const z = new Float32Array(W * H);
  for (let y = 0; y < H; y += PRUH) {
    const h = Math.min(PRUH, H - y);
    const n = o.maxY - y * KROK;
    z.set(nactiTiff(await stahni(`${DMR}?${new URLSearchParams({
      bbox: [o.minX, n - h * KROK, o.minX + W * KROK, n].join(','), bboxSR: '5514', imageSR: '5514', size: `${W},${h}`,
      format: 'tiff', pixelType: 'F32', noData: '-9999', interpolation: 'RSP_BilinearInterpolation', compression: 'None', f: 'image',
    })}`)).hodnoty, y * W);
  }
  return (X, Y) => {
    const [x, y] = [(X - o.minX) / KROK - 0.5, (o.maxY - Y) / KROK - 0.5];
    const [a, b] = [Math.floor(x), Math.floor(y)];
    if (a < 0 || b < 0 || a + 1 >= W || b + 1 >= H) return NaN;
    const [u, w, i] = [x - a, y - b, b * W + a];
    const rohy = [z[i], z[i + 1], z[i + W], z[i + W + 1]];
    if (rohy.some((v) => !jeVyska(v))) return NaN;
    return (rohy[0] * (1 - u) + rohy[1] * u) * (1 - w) + (rohy[2] * (1 - u) + rohy[3] * u) * w;
  };
}

/** O kolik metrů terén klesá zleva doprava napříč čárou (medián po 5 m), null bez výšek. */
export function pokles(body, vyska) {
  const rozdily = [];
  for (let i = 2; i < body.length; i += 2) {
    const [x1, y1, x2, y2] = body.slice(i - 2, i + 2);
    const L = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(1, Math.round(L / 5));
    for (let k = 0; L && k < n; k++) {
      const t = (k + 0.5) / n;
      const [X, Y] = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
      const [nx, ny] = [((y2 - y1) / L) * ODSTUP, (-(x2 - x1) / L) * ODSTUP]; // doprava od směru
      const d = vyska(X - nx, Y - ny) - vyska(X + nx, Y + ny);
      if (Number.isFinite(d)) rozdily.push(d);
    }
  }
  if (!rozdily.length) return null;
  return rozdily.sort((a, b) => a - b)[rozdily.length >> 1];
}


/** Otočí srázy zoubky po svahu, vynechá ploché a příliš krátké. Bez výšek (vyska = null) se srázy nechají, jak jsou. */
export function upravSrazy(srazy, vyska, meritko) {
  const souhrn = { celkem: srazy.length, otoceno: 0, ploche: 0, kratke: 0, metru: 0 };
  const vysledek = [];
  for (const s of srazy) {
    if (delka(s.body) < (MIN_DELKA_MM * meritko) / 1000) { souhrn.kratke++; continue; }
    const p = vyska && pokles(s.body, vyska);
    if (p !== null && Math.abs(p) < MIN_PREVYSENI) { souhrn.ploche++; continue; }
    let { body } = s;
    if (p !== null && p < 0) {
      souhrn.otoceno++;
      body = [];
      for (let i = s.body.length - 2; i >= 0; i -= 2) body.push(s.body[i], s.body[i + 1]);
    }
    souhrn.metru += delka(body);
    vysledek.push({ ...s, body });
  }
  return { srazy: vysledek, souhrn };
}
/** Malý kruhový sráz se zoubky dovnitř je jáma: zoubky by se v něm slily, dostane bodovou značku 112. */
export function jamy(srazy) {
  const vysledek = { srazy: [], jamy: [] };
  for (const s of srazy) {
    const b = s.body;
    const [xs, ys] = [b.filter((_, i) => !(i % 2)), b.filter((_, i) => i % 2)];
    const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    let obsah = 0;
    for (let i = 0; i < b.length; i += 2) { const j = (i + 2) % b.length; obsah += b[i] * b[j + 1] - b[j] * b[i + 1]; }
    const mezera = Math.hypot(b[0] - b.at(-2), b[1] - b.at(-1));
    if (Math.max(x2 - x1, y2 - y1) < 35 && mezera < 0.3 * delka(b) && obsah < 0) vysledek.jamy.push({ typ: 'bod', kod: '112', x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
    else vysledek.srazy.push(s);
  }
  return vysledek;
}