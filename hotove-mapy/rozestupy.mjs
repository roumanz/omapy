/**
 * Čitelnost podle ISOM 2017-2 (2.11.3): mezi značkami má být aspoň 0,15 mm, skála se má s vrstevnicí překrývat.
 * Cesty zůstávají na místě, ostatní čáry se od souběžných sousedů odsunou. Čáry jsou [x1, y1, …] v S-JTSK.
 */
import { Sit, delka, kusy, zahusti } from './kresba.mjs';

const MM = 15; // m v terénu na 1 mm značky
export const MEZERA = 0.15 * MM;
/** Polovina šířky čar v metrech. */
export const POLOVINA = Object.fromEntries(Object.entries({
  101: 0.07, 102: 0.125, 103: 0.05, 104: 0.125, 107: 0.125, 202: 0.125, 305: 0.09, 306: 0.09, 503: 0.175, 504: 0.175, 505: 0.125, 506: 0.09,
  508: 0.07, 509: 0.225, 510: 0.07, '104.2': 0.125, '513.1': 0.07, '520.1': 0.09,
}).map(([k, v]) => [k, v * MM]));
/** Poloměr bodových značek v metrech. */
const POLOMER = Object.fromEntries(Object.entries({
  109: 0.25, 110: 0.4, 111: 0.4, 112: 0.4, 204: 0.2, 207: 0.45, 311: 0.4, 417: 0.55, 418: 0.3, 524: 0.7, 526: 0.4, '203.1': 0.4, '521.1': 0.25, '523.1': 0.4,
}).map(([k, v]) => [k, v * MM]));

const KROK = 3; // m mezi body
const BUNKA = 10; // m, musí pokrýt největší potřebnou vzdálenost os a půl kroku
const SOUBEH = 0.87; // kosinus 30°, při větším úhlu jde o křížení
const VYHLAZENI = 6; // kolikrát se posun v každém kole vyhladí, ať na čáře nevzniknou zuby
const MIN_SKALA = 9.75; // m, 0,65 mm
const MAX_SPOJ = 6; // m, menší mezeru mezi skalami na téže vrstevnici nejde zřetelně nakreslit

/** Mřížka krátkých úseček, každá je v buňce svého středu. */
class Mrizka {
  constructor(o) {
    [this.x, this.y] = [o.minX - 50, o.minY - 50];
    this.sirka = Math.ceil((o.maxX - o.minX + 100) / BUNKA);
    this.vyska = Math.ceil((o.maxY - o.minY + 100) / BUNKA);
    this.prvni = new Int32Array(this.sirka * this.vyska);
  }

  napln(n, stred) {
    this.prvni.fill(-1);
    if (!this.dalsi || this.dalsi.length < n) this.dalsi = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const s = stred(i);
      const k = s ? this.bunka(s[0], s[1]) : -1;
      if (k < 0) continue;
      this.dalsi[i] = this.prvni[k];
      this.prvni[k] = i;
    }
  }

  bunka(x, y) {
    const [a, b] = [Math.floor((x - this.x) / BUNKA), Math.floor((y - this.y) / BUNKA)];
    return a < 1 || b < 1 || a >= this.sirka - 1 || b >= this.vyska - 1 ? -1 : b * this.sirka + a;
  }

  okoli(x, y, f) {
    const k = this.bunka(x, y);
    if (k < 0) return;
    for (let b = -this.sirka; b <= this.sirka; b += this.sirka) {
      for (let a = -1; a <= 1; a++) for (let i = this.prvni[k + a + b]; i >= 0; i = this.dalsi[i]) f(i);
    }
  }
}

/** Body všech čar v jednom poli. Úsečka i vede z bodu i do i + 1, na konci čáry není. */
function uzly(cary) {
  const u = { x: [], y: [], c: [], w: [], s: [], cary: [] };
  for (const [j, c] of cary.entries()) {
    const b = zahusti(c.body, KROK);
    const od = u.x.length;
    let s = 0;
    for (let i = 0; i < b.length; i += 2) {
      if (i) s += Math.hypot(b[i] - b[i - 2], b[i + 1] - b[i - 1]);
      u.x.push(b[i]); u.y.push(b[i + 1]); u.c.push(j); u.w.push(POLOVINA[c.kod]); u.s.push(s);
    }
    u.cary.push({ od, po: u.x.length - 1, L: s, kruh: Boolean(c.uzavrena) });
  }
  return u;
}

/**
 * Odsune pohyblivé čáry od pevných a (vzajemne) od sebe navzájem, nejvýš o max metrů.
 * @param skaly čáry skal, které si vezmou souběžnou vrstevnici pod sebe; vrací se znovu, už napojené
 */
export function rozestup(pohyblive, pevne, { o, max, vzajemne = false, drzKonce = false, skaly = [], kol = 24 }) {
  const u = uzly(pohyblive);
  const n = u.x.length;
  const [X, Y] = [Float64Array.from(u.x), Float64Array.from(u.y)];
  const [dx, dy] = [new Float64Array(n), new Float64Array(n)];
  const konec = (i) => i === u.cary[u.c[i]].po;
  const soused = (i, k) => { // o k bodů dál po čáře, kruh má první bod stejný jako poslední
    const { od, po, kruh } = u.cary[u.c[i]];
    const d = po - od;
    return kruh && d > 2 ? od + (((i - od + k) % d) + d) % d : Math.max(od, Math.min(po, i + k));
  };

  const naSkale = new Uint8Array(n);
  const volneSkaly = napojSkaly(skaly);

  /** Vybere skalám vrstevnici, která je nejblíž a vede stejným směrem, a přitáhne ji. */
  function napojSkaly(seznam) {
    if (!seznam.length) return [];
    const sit = new Sit(pohyblive.map((c, j) => ({ ...c, j })));
    const zbyle = [];
    for (const s of seznam) {
      const b = zahusti(s.body, KROK);
      const hlasy = new Map();
      for (let i = 0; i < b.length; i += 2) {
        const k = Math.min(Math.max(i, 2), b.length - 2);
        const [tx, ty] = [b[k] - b[k - 2], b[k + 1] - b[k - 1]];
        const L = Math.hypot(tx, ty) || 1;
        const videne = new Set();
        for (const q of sit.okoli(b[i], b[i + 1], 8)) {
          if (videne.has(q.u.c.j) || Math.abs(tx * q.u.tx + ty * q.u.ty) / L < 0.6) continue;
          videne.add(q.u.c.j);
          const h = hlasy.get(q.u.c.j) || { n: 0, d: 0 };
          hlasy.set(q.u.c.j, { n: h.n + 1, d: h.d + q.d });
        }
      }
      const bodu = b.length / 2;
      const nej = [...hlasy].filter(([, h]) => h.n >= bodu * 0.6).sort((p, q) => p[1].d / p[1].n - q[1].d / q[1].n)[0];
      if (!nej) { zbyle.push(s); continue; }
      const na = new Sit([s]);
      const { od, po } = u.cary[nej[0]];
      for (let i = od; i <= po; i++) {
        const q = na.nejbliz(u.x[i], u.y[i], 9);
        if (!q || q.zaKoncem) continue;
        const t = Math.max(0, Math.min(q.u.L, (u.x[i] - q.u.x1) * q.u.tx + (u.y[i] - q.u.y1) * q.u.ty));
        naSkale[i] = 1;
        dx[i] = q.u.x1 + t * q.u.tx - u.x[i];
        dy[i] = q.u.y1 + t * q.u.ty - u.y[i];
      }
    }
    for (const { od, po } of u.cary) { // malé mezery spojit, krátké kusy prodloužit
      const beh = (hodnota) => { const v = []; for (let i = od; i <= po; i++) if (naSkale[i] === hodnota) { const a = i; while (i < po && naSkale[i + 1] === hodnota) i++; v.push([a, i]); } return v; };
      for (const [a, z] of beh(0)) if (a > od && z < po && u.s[z + 1] - u.s[a - 1] < MAX_SPOJ) naSkale.fill(1, a, z + 1);
      for (let [a, z] of beh(1)) {
        while (u.s[z] - u.s[a] < MIN_SKALA && (a > od || z < po)) { if (a > od) a--; if (z < po) z++; }
        naSkale.fill(1, a, z + 1);
      }
    }
    for (let i = 0; i < n; i++) if (naSkale[i]) u.w[i] = Math.max(u.w[i], POLOVINA[202]);
    return zbyle;
  }

  const vyhlad = (d) => {
    const v = new Float64Array(n);
    for (let i = 0; i < n; i++) v[i] = (d[soused(i, -1)] + 2 * d[i] + d[soused(i, 1)]) / 4;
    d.set(v);
  };
  const zamek = new Float64Array(n).fill(1);
  const uprav = () => {
    for (let i = 0; i < n; i++) {
      const L = Math.hypot(dx[i], dy[i]);
      let k = L > max ? max / L : 1;
      if (drzKonce) { const { L: cela } = u.cary[u.c[i]]; k *= Math.min(1, Math.min(u.s[i], cela - u.s[i]) / 15); }
      dx[i] *= k * zamek[i]; dy[i] *= k * zamek[i];
      X[i] = u.x[i] + dx[i]; Y[i] = u.y[i] + dy[i];
    }
  };
  for (let k = 0; k < 4 && skaly.length; k++) { vyhlad(dx); vyhlad(dy); }
  uprav();

  const P = uzly([...pevne, ...volneSkaly]);
  const pevna = new Mrizka(o);
  pevna.napln(P.x.length, (i) => (i === P.cary[P.c[i]].po ? null : [(P.x[i] + P.x[i + 1]) / 2, (P.y[i] + P.y[i + 1]) / 2]));
  const vlastni = new Mrizka(o);
  const naplnVlastni = () => vlastni.napln(n, (i) => (konec(i) ? null : [(X[i] + X[i + 1]) / 2, (Y[i] + Y[i + 1]) / 2]));
  const [px, py] = [new Float64Array(n), new Float64Array(n)];

  for (let kolo = 0; kolo < kol; kolo++) {
    if (vzajemne) naplnVlastni();
    let chyb = 0;
    for (let i = 0; i < n; i++) {
      const [a, z] = [soused(i, -1), soused(i, 1)];
      let [tx, ty] = [X[z] - X[a], Y[z] - Y[a]];
      const T = Math.hypot(tx, ty) || 1;
      tx /= T; ty /= T;
      let [vx, vy, nejvic] = [0, 0, 0];
      const odtlac = (x1, y1, x2, y2, potreba, podil) => {
        const [ux, uy] = [x2 - x1, y2 - y1];
        const L = Math.hypot(ux, uy);
        if (!L || Math.abs(tx * ux + ty * uy) < SOUBEH * L) return;
        const t = ((X[i] - x1) * ux + (Y[i] - y1) * uy) / L / L;
        if (t < -0.01 || t > 1.01) return; // vedle úsečky, ne za ní
        const [ex, ey] = [X[i] - x1 - t * ux, Y[i] - y1 - t * uy];
        const d = Math.hypot(ex, ey);
        const chybi = (potreba + 0.3 - d) * podil;
        if (chybi <= 0) return;
        const [sx, sy] = d > 0.05 ? [ex / d, ey / d] : [uy / L, -ux / L];
        vx += sx * chybi; vy += sy * chybi;
        nejvic = Math.max(nejvic, chybi);
      };
      pevna.okoli(X[i], Y[i], (k) => odtlac(P.x[k], P.y[k], P.x[k + 1], P.y[k + 1], u.w[i] + P.w[k] + MEZERA, 1));
      if (vzajemne) vlastni.okoli(X[i], Y[i], (k) => {
        if (u.c[k] === u.c[i]) {
          const r = Math.abs(u.s[k] - u.s[i]);
          const { L, kruh } = u.cary[u.c[i]];
          if ((kruh ? Math.min(r, L - r) : r) < 20) return;
        }
        odtlac(X[k], Y[k], X[k + 1], Y[k + 1], u.w[i] + Math.max(u.w[k], u.w[k + 1]) + MEZERA, 0.5);
      });
      const V = Math.hypot(vx, vy);
      const m = V > nejvic ? nejvic / V : 1; // víc úseček téhož souseda se nesčítá
      px[i] = vx * m; py[i] = vy * m;
      if (nejvic > 0.5) chyb++;
    }
    if (!chyb) break;
    for (let i = 0; i < n; i++) { dx[i] += px[i]; dy[i] += py[i]; }
    for (let k = 0; k < VYHLAZENI; k++) { vyhlad(dx); vyhlad(dy); }
    uprav();
  }

  let vraceno = 0;
  for (let pokus = 0; vzajemne && pokus < 8; pokus++) { // posun nesmí vytvořit křížení
    naplnVlastni();
    const spatne = new Set();
    for (let i = 0; i < n; i++) {
      if (konec(i)) continue;
      vlastni.okoli(X[i], Y[i], (k) => {
        if (k <= i + 1 || (u.c[k] === u.c[i] && u.s[k] - u.s[i] > u.cary[u.c[i]].L - 2 * KROK)) return;
        if (krizi(X[i], Y[i], X[i + 1], Y[i + 1], X[k], Y[k], X[k + 1], Y[k + 1])) { spatne.add(i); spatne.add(k); }
      });
    }
    if (!spatne.size) break;
    vraceno += spatne.size;
    const R = 8 + 4 * pokus;
    for (const i of spatne) for (let k = -2 * R; k <= 2 * R; k++) { const j = soused(i, k); zamek[j] = Math.min(zamek[j], Math.max(0, Math.abs(k) / R - 1)); }
    uprav();
  }

  let [posunuto, nejvic] = [0, 0];
  const cary = pohyblive.map((c, j) => {
    const { od, po } = u.cary[j];
    let m = 0;
    for (let i = od; i <= po; i++) m = Math.max(m, Math.hypot(dx[i], dy[i]));
    if (m < 0.3) return c;
    posunuto++;
    nejvic = Math.max(nejvic, m);
    const body = [];
    for (let i = od; i <= po; i++) body.push(X[i], Y[i]);
    if (c.uzavrena) { body[body.length - 2] = body[0]; body[body.length - 1] = body[1]; }
    return { ...c, body, ...(c.krivka && { krivka: c.krivka / 3 }) }; // volnější proložení by mezery zase zmenšilo
  });
  const napojene = [];
  for (const { od, po } of u.cary) {
    for (let i = od; i <= po; i++) {
      if (!naSkale[i]) continue;
      const body = [];
      for (; i <= po && naSkale[i]; i++) body.push(X[i], Y[i]);
      if (body.length >= 4) napojene.push({ typ: 'cara', kod: '202', body, uzavrena: false });
    }
  }
  return { cary, skaly: [...napojene, ...volneSkaly], souhrn: { posunuto, nejvic: Number(nejvic.toFixed(1)), vraceno, skalyNaVrstevnici: napojene.length, skalyMimo: volneSkaly.length } };
}

function krizi(ax, ay, bx, by, cx, cy, ex, ey) {
  const s = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  return s(ax, ay, bx, by, cx, cy) * s(ax, ay, bx, by, ex, ey) < 0 && s(cx, cy, ex, ey, ax, ay) * s(cx, cy, ex, ey, bx, by) < 0;
}

const VRSTEVNICE = ['101', '102', '103'];
const HNEDE = ['109', '110', '111', '112'];

/** Kupky a prohlubně se vrstevnice nesmí dotknout. Kde pro značku není místo, vrstevnice se kolem ní přeruší. */
export function uvolniHnedeBody(prvky) {
  const mrize = new Map();
  for (const p of prvky) if (p.typ === 'bod' && HNEDE.includes(p.kod)) { const k = `${Math.floor(p.x / 20)},${Math.floor(p.y / 20)}`; if (!mrize.has(k)) mrize.set(k, []); mrize.get(k).push(p); }
  let preruseno = 0;
  const nove = prvky.flatMap((p) => {
    if (p.typ !== 'cara' || !VRSTEVNICE.includes(p.kod)) return p;
    const volno = (x, y) => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of mrize.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) || []) if (Math.hypot(q.x - x, q.y - y) < POLOMER[q.kod] + POLOVINA[p.kod] + MEZERA - 0.2) return false;
      return true;
    };
    const casti = kusy(zahusti(p.body, 1), volno, p.uzavrena);
    if (casti.length === 1 && casti[0].cela) return p;
    preruseno++;
    return casti.filter((k) => delka(k.body) > 9).map((k) => ({ ...p, body: k.body, uzavrena: false }));
  });
  return { prvky: nove, preruseno };
}

/** Posune bodové značky (nejvýš 0,5 mm) na nejbližší volné místo. Strom, pro který místo není, se vynechá. */
export function rozestupBodu(prvky) {
  const cary = prvky.filter((p) => p.typ === 'cara' && POLOVINA[p.kod]);
  const budovy = prvky.filter((p) => p.typ === 'plocha' && ['521', '522'].includes(p.kod)).flatMap((p) => p.obrysy.map((body) => ({ kod: 'budova', body })));
  const sit = new Sit([...cary, ...budovy]);
  const hotove = new Map();
  const souhrn = { posunuto: 0, vynechanoStromu: 0, tesne: 0 };
  const volno = (p, x, y) => {
    const r = POLOMER[p.kod] + MEZERA;
    for (const q of sit.okoli(x, y, 20)) {
      const { kod } = q.u.c;
      if (VRSTEVNICE.includes(kod) && !HNEDE.includes(p.kod)) continue; // s jinou barvou se vrstevnice překrývat smí
      if (kod === '520.1' && p.kod === '521.1') continue; // domek smí stát na hranici pozemku
      const sirka = kod === '104' && q.strana > 0 && !q.zaKoncem ? 0.525 * MM : POLOVINA[kod] || 0;
      if (q.d < r + sirka - 0.1) return false;
    }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const q of hotove.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) || []) if (Math.hypot(q.x - x, q.y - y) < r + POLOMER[q.kod]) return false;
    }
    return true;
  };
  const poradi = prvky.filter((p) => p.typ === 'bod' && POLOMER[p.kod]).sort((a, b) => (a.kod === '418') - (b.kod === '418'));
  const nove = new Map();
  for (const p of poradi) {
    let misto = volno(p, p.x, p.y) ? [p.x, p.y] : null;
    for (let r = 1; !misto && r <= 7.5; r += 1) {
      for (let k = 0; !misto && k < 16; k++) { const [x, y] = [p.x + r * Math.cos((k * Math.PI) / 8), p.y + r * Math.sin((k * Math.PI) / 8)]; if (volno(p, x, y)) misto = [x, y]; }
      if (misto) souhrn.posunuto++;
    }
    if (!misto && p.kod === '418') { souhrn.vynechanoStromu++; nove.set(p, null); continue; }
    if (!misto) souhrn.tesne++;
    const q = { ...p, x: misto?.[0] ?? p.x, y: misto?.[1] ?? p.y };
    nove.set(p, q);
    const k = `${Math.floor(q.x / 20)},${Math.floor(q.y / 20)}`;
    if (!hotove.has(k)) hotove.set(k, []);
    hotove.get(k).push(q);
  }
  return { prvky: prvky.flatMap((p) => (nove.has(p) ? nove.get(p) || [] : p)), souhrn };
}

const MIN_PLOCHA = { 401: 68, 403: 225, 406: 225, 412: 2025, 413: 900, 414: 900, 501: 225, 520: 225, 301: 68, 308: 47 }; // m²
const MIN_KRUH = [9, 13.5]; // m, nejmenší šířka a délka kupky

/** Nejmenší rozměry: malé budovy dostanou značku nejmenší budovy, příliš malé plochy a kruhy vrstevnic se vynechají. */
export function nejmensi(prvky) {
  const souhrn = { budovy: 0, plochy: 0, kruhy: 0 };
  const obsah = (b) => { let s = 0; for (let i = 0; i < b.length; i += 2) { const j = (i + 2) % b.length; s += b[i] * b[j + 1] - b[j] * b[i + 1]; } return Math.abs(s) / 2; };
  /** Rozměry nejmenšího natočeného obdélníku kolem bodů, kratší první. */
  const rozmery = (b) => {
    let nej = [Infinity, Infinity];
    for (let u = 0; u < Math.PI / 2; u += Math.PI / 24) {
      const [c, s] = [Math.cos(u), Math.sin(u)];
      let [a1, a2, b1, b2] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < b.length; i += 2) { const [p, q] = [b[i] * c + b[i + 1] * s, b[i + 1] * c - b[i] * s]; a1 = Math.min(a1, p); a2 = Math.max(a2, p); b1 = Math.min(b1, q); b2 = Math.max(b2, q); }
      if ((a2 - a1) * (b2 - b1) < nej[0] * nej[1]) nej = [Math.min(a2 - a1, b2 - b1), Math.max(a2 - a1, b2 - b1)];
    }
    return nej;
  };
  const vysledek = prvky.flatMap((p) => {
    if (p.typ === 'plocha' && p.kod === '521' && p.obrysy.length === 1) {
      const b = p.obrysy[0];
      if (obsah(b) >= 56 || rozmery(b)[1] > 11) return p; // nejmenší budova je 7,5 × 7,5 m
      souhrn.budovy++;
      const [xs, ys] = [b.filter((_, i) => !(i % 2)), b.filter((_, i) => i % 2)];
      return { typ: 'bod', kod: '521.1', x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    }
    if (p.typ === 'plocha' && MIN_PLOCHA[p.kod] && p.obrysy.length && obsah(p.obrysy[0]) < MIN_PLOCHA[p.kod]) { souhrn.plochy++; return []; }
    if (p.typ === 'cara' && ['101', '102'].includes(p.kod) && p.uzavrena) {
      const [w, h] = rozmery(p.body);
      if (w < MIN_KRUH[0] - 2.1 || h < MIN_KRUH[1] - 2.1) { souhrn.kruhy++; return []; } // klíč měří vnější okraj čáry
    }
    return p;
  });
  return { prvky: vysledek, souhrn };
}
