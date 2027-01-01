// node citelnost.mjs <mapa.omap> [...]: kde mapa porušuje nejmenší mezery ISOM 2017-2 (2.11.3). Měří hotový soubor, ne generátor.
import { readFileSync } from 'node:fs';
import { Sit, delka } from '../kresba.mjs';

const MM = 15; // m na mm značky
const MEZERA = 0.15 * MM;
const POL = { 101: 0.07, 102: 0.125, 103: 0.05, 107: 0.125, 104: 0.125, '104.2': 0.125, 202: 0.125, 305: 0.09, 306: 0.09, 503: 0.175, 504: 0.175, 505: 0.125, 506: 0.09, 508: 0.07, 509: 0.225, 510: 0.07, '513.1': 0.07 };
const BOD = { 109: 0.25, 110: 0.4, 111: 0.4, 204: 0.2, 207: 0.45, 417: 0.55, 418: 0.3, 311: 0.4, 312: 0.45, 524: 0.7, 526: 0.4, 112: 0.4, '521.1': 0.25, '523.1': 0.4, '203.1': 0.4 };
const DRUH = (k) => ({ 101: 'vrstevnice', 102: 'vrstevnice', 103: 'vrstevnice', 107: 'ryha', 104: 'sraz', '104.2': 'sraz', 202: 'skala', 305: 'voda', 306: 'voda', 510: 'vedeni', 508: 'prusek', '513.1': 'zed' })[k] || 'cesta';

export function nacti(soubor) {
  const t = readFileSync(soubor, 'utf8');
  const kody = new Map([...t.matchAll(/<symbol type="\d+" id="(\d+)" code="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const cary = [];
  const body = [];
  for (const m of t.matchAll(/<object type="(\d)" symbol="(\d+)"[^>]*>(?:<tags>.*?<\/tags>)?\s*<coords count="\d+">([^<]*)</g)) {
    const kod = kody.get(m[2]);
    const c = m[3].split(';').filter(Boolean).map((q) => q.split(' ').map(Number));
    if (m[1] === '0') { if (BOD[kod]) body.push({ kod, x: c[0][0] / 100, y: -c[0][1] / 100 }); continue; }
    if (!POL[kod]) continue;
    const b = [];
    for (let i = 0; i < c.length; i++) {
      b.push(c[i][0] / 100, -c[i][1] / 100);
      if ((c[i][2] & 1) && i + 3 < c.length) {
        const [p, q, r, s] = c.slice(i, i + 4);
        for (const u of [0.25, 0.5, 0.75]) {
          const w = 1 - u;
          const f = (k) => (w ** 3 * p[k] + 3 * w * w * u * q[k] + 3 * w * u * u * r[k] + u ** 3 * s[k]) / 100;
          b.push(f(0), -f(1));
        }
        i += 2;
      }
    }
    cary.push({ kod, body: b });
  }
  return { cary, body };
}

export function zmer({ cary, body }) {
  const sit = new Sit(cary);
  const v = {};
  const pridej = (k, x, y, kolik) => { const q = v[k] ||= { kolik: 0, mista: [] }; q.kolik += kolik; if (!q.mista.some(([a, b]) => Math.hypot(a - x, b - y) < 60)) q.mista.push([x, y]); };
  const okraj = (c, strana) => (POL[c.kod] + (c.kod === '104' && strana ? 0.4 : 0)) * MM; // srázu se počítají i zoubky
  const KROK = 3;
  let kryti = 0;
  let skal = 0;
  for (const c of cary) {
    const b = c.body;
    const celkem = delka(b);
    let projeto = 0;
    let naVrstevnici = 0;
    for (let i = 2; i < b.length; i += 2) {
      const [dx, dy] = [b[i] - b[i - 2], b[i + 1] - b[i - 1]];
      const L = Math.hypot(dx, dy);
      if (!L) continue;
      const n = Math.max(1, Math.round(L / KROK));
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const [x, y] = [b[i - 2] + dx * u, b[i - 1] + dy * u];
        const s = projeto + L * u;
        const videno = new Set();
        for (const q of sit.okoli(x, y, 19)) {
          const e = q.u.c;
          if (e === c || q.zaKoncem) continue;
          const [A, B] = [DRUH(c.kod), DRUH(e.kod)];
          if (A === 'skala' && B === 'vrstevnice' && q.d < (POL[202] + 0.07) * MM) naVrstevnici += L / n;
          if (A > B || (A === B && c === e)) continue;
          const par = `${A}–${B}`;
          if (A === 'cesta' && B === 'cesta') continue;
          const cos = Math.abs(dx * q.u.tx + dy * q.u.ty) / L;
          if (cos < 0.87) continue; // křížení
          if ((par === 'sraz–vrstevnice')) continue; // výjimka klíče
          const potreba = okraj(c, c.kod === '104' && (q.u.x1 + ((x - q.u.x1) * q.u.tx + (y - q.u.y1) * q.u.ty) * q.u.tx - x) * dy - (q.u.y1 + ((x - q.u.x1) * q.u.tx + (y - q.u.y1) * q.u.ty) * q.u.ty - y) * dx > 0)
            + okraj(e, e.kod === '104' && q.strana > 0) + MEZERA;
          const prekryto = par === 'skala–vrstevnice' && q.d < 0.1 * MM; // vrstevnice vede přímo po skále
          if (q.d < potreba - 0.4 && !prekryto && !videno.has(par) && (A !== B || Math.min(s, celkem - s) > 2)) { videno.add(par); pridej(par, x, y, (L / n) / (A === B ? 2 : 1)); }
        }
      }
      projeto += L;
    }
    if (c.kod === '202') { skal++; if (naVrstevnici > 0.3 * celkem) kryti++; }
  }
  for (const [i, p] of body.entries()) {
    for (const q of sit.okoli(p.x, p.y, 20)) {
      const k = q.u.c.kod;
      if (DRUH(k) === 'vrstevnice' && !['109', '110', '111', '112'].includes(p.kod)) continue; // výjimka pro jiné barvy
      if (DRUH(k) === 'voda' && p.kod === '312') continue;
      if (q.d < (BOD[p.kod] + 0.15) * MM + okraj(q.u.c, q.strana > 0 && !q.zaKoncem) - 0.4) { pridej(`bod ${p.kod}–${DRUH(k)}`, p.x, p.y, 1); break; }
    }
    for (let j = i + 1; j < body.length; j++) { const r = body[j]; if (Math.hypot(r.x - p.x, r.y - p.y) < (BOD[p.kod] + BOD[r.kod] + 0.15) * MM - 0.4) pridej('bod–bod', p.x, p.y, 1); }
  }
  return { v, skal, kryti };
}

if (process.argv[1].endsWith('citelnost.mjs')) {
  for (const soubor of process.argv.slice(2)) {
    const { v, skal, kryti } = zmer(nacti(soubor));
    console.log(`\n${soubor.split(/[\\/]/).slice(-3).join('/')}: skály napojené na vrstevnici ${kryti} z ${skal}`);
    for (const [k, q] of Object.entries(v).sort((a, b) => b[1].kolik - a[1].kolik)) console.log(`  ${k}: ${Math.round(q.kolik)} ${k.startsWith('bod') ? 'ks' : 'm'}, míst ${q.mista.length}, např. ${q.mista.slice(0, 3).map((p) => p.map(Math.round).join(' ')).join(' | ')}`);
  }
}
