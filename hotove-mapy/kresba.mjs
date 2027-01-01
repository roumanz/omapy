/**
 * Kartografické úpravy lesní mapy: srázy se odsunou od cest, vrstevnice se kolem nich přeruší
 * a drobné prvky ze ZABAGED dostanou místo a natočení. Čáry jsou [x1, y1, …] v S-JTSK.
 */
const MM = 15; // m v terénu na 1 mm značky: ISOM je pro 1:15 000, při 1:10 000 se značky zvětší 1,5×
const CARA = 0.125 * MM; // polovina tloušťky srázu
const ZOUBKY = 0.525 * MM; // kam od osy srázu dosáhnou zoubky (vpravo od směru kreslení)
const MEZERA = 0.15 * MM; // nejmenší mezera mezi značkami podle ISOM 2017-2
const MAX_POSUN = 9; // m
const MIN_SRAZ = 0.6 * MM;
const MIN_KUS = 20; // m, kratší zbytek vrstevnice mezi dvěma přerušeními zmizí
const POLOVINA = { 503: 0.175 * MM, 504: 0.175 * MM, 505: 0.125 * MM, 506: 0.09 * MM, 509: 0.225 * MM, 305: 0.09 * MM, 306: 0.09 * MM, '513.1': 0.07 * MM }; // šířky pevných čar

export const delka = (b) => { let s = 0; for (let i = 2; i < b.length; i += 2) s += Math.hypot(b[i] - b[i - 2], b[i + 1] - b[i - 1]); return s; };

/** Přidá body, aby byly od sebe nejvýš „krok“ metrů. */
export function zahusti(b, krok) {
  const v = [b[0], b[1]];
  for (let i = 2; i < b.length; i += 2) {
    const [x, y, dx, dy] = [b[i - 2], b[i - 1], b[i] - b[i - 2], b[i + 1] - b[i - 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / krok));
    for (let k = 1; k <= n; k++) v.push(x + (dx * k) / n, y + (dy * k) / n);
  }
  return v;
}

/** Rychlé hledání úseček v okolí bodu. */
export class Sit {
  constructor(cary, bunka = 20) {
    this.bunka = bunka;
    this.mrizka = new Map();
    for (const c of cary) {
      for (let i = 2; i < c.body.length; i += 2) {
        const [x1, y1, x2, y2] = c.body.slice(i - 2, i + 2);
        const L = Math.hypot(x2 - x1, y2 - y1);
        if (!L) continue;
        const u = { x1, y1, L, tx: (x2 - x1) / L, ty: (y2 - y1) / L, c };
        for (let a = Math.floor(Math.min(x1, x2) / bunka); a <= Math.floor(Math.max(x1, x2) / bunka); a++) {
          for (let b = Math.floor(Math.min(y1, y2) / bunka); b <= Math.floor(Math.max(y1, y2) / bunka); b++) {
            const k = `${a},${b}`;
            if (!this.mrizka.has(k)) this.mrizka.set(k, []);
            this.mrizka.get(k).push(u);
          }
        }
      }
    }
  }

  /** Úsečky do vzdálenosti r (nejvýš velikost buňky): d, strana (kladná = bod leží vpravo od směru) a úsečka u. */
  * okoli(x, y, r) {
    const [A, B] = [Math.floor(x / this.bunka), Math.floor(y / this.bunka)];
    const videne = new Set();
    for (let a = A - 1; a <= A + 1; a++) {
      for (let b = B - 1; b <= B + 1; b++) {
        for (const u of this.mrizka.get(`${a},${b}`) || []) {
          if (videne.has(u)) continue;
          videne.add(u);
          const [dx, dy] = [x - u.x1, y - u.y1];
          const t = dx * u.tx + dy * u.ty;
          const s = Math.max(0, Math.min(u.L, t));
          const d = Math.hypot(dx - s * u.tx, dy - s * u.ty);
          if (d <= r) yield { d, u, strana: dx * u.ty - dy * u.tx, zaKoncem: t < 0 || t > u.L };
        }
      }
    }
  }

  nejbliz(x, y, r) {
    let v = null;
    for (const q of this.okoli(x, y, r)) if (!v || q.d < v.d) v = q;
    return v;
  }
}

/** Rozdělí čáru na souvislé kusy bodů, pro které platí podmínka. */
export function kusy(b, plati, uzavrena = false) {
  const n = b.length / 2;
  const ok = Array.from({ length: n }, (_, i) => plati(b[2 * i], b[2 * i + 1]));
  if (ok.every(Boolean)) return [{ body: b, cela: true }];
  const poradi = [];
  if (uzavrena) { // začne se v přerušeném místě, ať se kruh nerozdělí i v náhodném začátku
    const od = ok.indexOf(false);
    for (let i = 0; i < n; i++) { const k = (od + i) % n; if (k || !i) poradi.push(k); }
  } else for (let i = 0; i < n; i++) poradi.push(i);
  const v = [];
  let kus = null;
  for (const [j, i] of poradi.entries()) {
    if (!ok[i]) { if (kus) kus.konecRezem = true; kus = null; continue; }
    if (!kus) v.push(kus = { body: [], zacatekRezem: uzavrena || j > 0, konecRezem: uzavrena });
    kus.body.push(b[2 * i], b[2 * i + 1]);
  }
  return v.filter((k) => k.body.length >= 4);
}

const BEZ_ZOUBKU = '104.2';
const RYHA = '107';
const zoubky = (kod) => (kod === BEZ_ZOUBKU || kod === RYHA ? CARA : ZOUBKY);
/** Kam od osy pevné čáry nebo jiného srázu sahá značka na straně bodu q. */
const dosah = (q) => (POLOVINA[q.u.c.kod] ?? (q.strana > 0 ? zoubky(q.u.c.kod) : CARA));

/**
 * Odsune srázy od souběžných cest, vody a od sebe navzájem, aby mezi značkami zůstala mezera; kde se s pevnou čárou
 * kříží, sráz přeruší. Delší srázy mají přednost. Když se dva nevejdou, kratší je bez zoubků, jak klíč dovoluje.
 */
export function odsunSrazy(srazy, cesty) {
  const sit = new Sit(cesty);
  const souhrn = { posunuto: 0, nejvic: 0, preruseno: 0, bezZoubku: 0 };
  const vysledek = [];
  for (const s of [...srazy].sort((p, q) => delka(q.body) - delka(p.body))) {
    const hotove = new Sit(vysledek);
    const okoli = function* okoli(x, y, r) { yield* sit.okoli(x, y, r); yield* hotove.okoli(x, y, r); };
    const b = zahusti(s.body, 3);
    const n = b.length / 2;
    const smer = Array.from({ length: n }, (_, i) => {
      const [a, c] = [Math.max(0, i - 2), Math.min(n - 1, i + 2)];
      const [x, y] = [b[2 * c] - b[2 * a], b[2 * c + 1] - b[2 * a + 1]];
      const L = Math.hypot(x, y) || 1;
      return [x / L, y / L];
    });
    /** Kolik v bodě chybí k potřebné mezeře, kladné = odsunout doprava od směru srázu. */
    const chybiV = (x, y, i, kod, jen = okoli) => {
      const [tx, ty] = smer[i];
      let [doprava, doleva] = [0, 0];
      for (const q of jen(x, y, 20)) {
        if (q.zaKoncem || Math.abs(tx * q.u.tx + ty * q.u.ty) < 0.75) continue; // jen souběh, křížení se přeruší níž
        const t = Math.max(0, Math.min(q.u.L, (x - q.u.x1) * q.u.tx + (y - q.u.y1) * q.u.ty));
        const [dx, dy] = [q.u.x1 + t * q.u.tx - x, q.u.y1 + t * q.u.ty - y];
        const vpravo = dx * ty - dy * tx > 0;
        const chybi = dosah(q) + MEZERA + (vpravo ? zoubky(kod) : CARA) - q.d;
        if (vpravo) doleva = Math.max(doleva, Math.min(chybi, MAX_POSUN));
        else doprava = Math.max(doprava, Math.min(chybi, MAX_POSUN));
      }
      return doprava && doleva ? (doprava - doleva) / 2 : doprava - doleva; // mezi dvěma sousedy doprostřed
    };
    const posunute = (kod) => {
      let posun = smer.map((_, i) => chybiV(b[2 * i], b[2 * i + 1], i, kod));
      posun = posun.map((_, i) => posun.slice(Math.max(0, i - 4), i + 5).reduce((a, c) => (Math.abs(c) > Math.abs(a) ? c : a), 0));
      posun = posun.map((_, i) => { const o = posun.slice(Math.max(0, i - 4), i + 5); return o.reduce((a, c) => a + c, 0) / o.length; });
      const nove = [];
      for (let i = 0; i < n; i++) nove.push(b[2 * i] + posun[i] * smer[i][1], b[2 * i + 1] - posun[i] * smer[i][0]);
      const tesne = smer.filter((_, i) => Math.abs(chybiV(nove[2 * i], nove[2 * i + 1], i, kod, (...a) => hotove.okoli(...a))) > 0.5).length / n;
      return { kod, nove, tesne, nejvic: Math.max(...posun.map(Math.abs)) };
    };
    let v = posunute(s.kod);
    if (v.tesne > 0.15) {
      const bez = posunute(BEZ_ZOUBKU);
      if (bez.tesne < v.tesne * 0.6) { v = bez; souhrn.bezZoubku++; }
    }
    if (v.nejvic > 0.5) souhrn.posunuto++;
    souhrn.nejvic = Math.max(souhrn.nejvic, v.nejvic);
    const volno = (x, y) => { for (const q of okoli(x, y, 12)) if (q.d < dosah(q) + CARA + 0.3) return false; return true; };
    const casti = kusy(v.nejvic > 0.05 ? v.nove : b, volno).filter((k) => k.cela || delka(k.body) >= MIN_SRAZ);
    if (casti.length !== 1 || !casti[0].cela) souhrn.preruseno++;
    for (const { body } of casti) vysledek.push({ ...s, kod: v.kod, body });
  }
  return { srazy: vysledek, souhrn };
}
/** Přeruší vrstevnice v místě srázů (i pod zoubky) a rýh a zahodí krátké zbytky mezi přerušeními. */
export function prerusVrstevnice(vrstevnice, srazy) {
  const sit = new Sit(srazy);
  const volno = (x, y) => {
    for (const q of sit.okoli(x, y, ZOUBKY + MEZERA)) {
      if (q.d < (q.strana > 0 && !q.zaKoncem ? zoubky(q.u.c.kod) : CARA) + MEZERA) return false;
    }
    return true;
  };
  const souhrn = { preruseno: 0, zbytku: 0, vynechanoMetru: 0 };
  const vysledek = vrstevnice.flatMap((v) => {
    const casti = kusy(zahusti(v.body, 2), volno, v.uzavrena);
    if (casti.length === 1 && casti[0].cela) return [v];
    souhrn.preruseno++;
    const nechat = casti.filter((k) => !(k.zacatekRezem && k.konecRezem && delka(k.body) < MIN_KUS) && delka(k.body) > 4);
    souhrn.zbytku += casti.length - nechat.length;
    souhrn.vynechanoMetru += delka(v.body) - nechat.reduce((a, k) => a + delka(k.body), 0);
    return nechat.map((k) => ({ ...v, body: k.body, uzavrena: false }));
  });
  return { vrstevnice: vysledek, souhrn };
}

/** Body po „krok“ metrech podél čáry, první a poslední půl kroku od konce. */
export function podelCary(b, krok) {
  const L = delka(b);
  const n = Math.max(1, Math.round(L / krok));
  const v = [];
  let [dalsi, projeto] = [L / n / 2, 0];
  for (let i = 2; i < b.length; i += 2) {
    const d = Math.hypot(b[i] - b[i - 2], b[i + 1] - b[i - 1]);
    while (d && dalsi <= projeto + d && v.length < n) {
      const t = (dalsi - projeto) / d;
      v.push([b[i - 2] + (b[i] - b[i - 2]) * t, b[i - 1] + (b[i + 1] - b[i - 1]) * t]);
      dalsi += L / n;
    }
    projeto += d;
  }
  return v;
}

/** Kam terén v bodě klesá, jednotkový vektor, nebo null na rovině a bez výšek. */
export function poSvahu(x, y, vyska, r = 10) {
  if (!vyska) return null;
  const [dx, dy] = [vyska(x - r, y) - vyska(x + r, y), vyska(x, y - r) - vyska(x, y + r)];
  const L = Math.hypot(dx, dy);
  return L > 0.2 ? [dx / L, dy / L] : null;
}