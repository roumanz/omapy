/**
 * Čtení a zápis objektů mapy .omap a geometrie nad nimi.
 * Všechno kromě upravených objektů zůstává v souboru bajt po bajtu stejné.
 * Jednotky: tisíciny mm na papíře (jako v souboru), plochy v tisícinách mm na druhou.
 */
const [KRIVKA, DIRA] = [1, 16]; // příznaky bodů
const DILEK = 60; // nejdelší úsek, na který se rozloží křivka

/** @returns {{ objekty: object[], zapis: (objekty: object[]) => string, symboly: Map<string,string> }} */
export function nacti(text) {
  const symboly = new Map(); // číslo v souboru → kód ISSprOM
  for (const [, atributy] of text.matchAll(/<symbol ([^>]*)>/g)) {
    const [id, kod] = [/\bid="(\d+)"/.exec(atributy)?.[1], /\bcode="([^"]*)"/.exec(atributy)?.[1]];
    if (id && kod && !symboly.has(id)) symboly.set(id, kod);
  }
  const casti = [];
  const objekty = [];
  for (const m of text.matchAll(/<objects count="\d+">([\s\S]*?)<\/objects>/g)) {
    const cast = casti.length;
    casti.push({ od: m.index, do: m.index + m[0].length });
    for (const [xml] of m[1].matchAll(/<object [\s\S]*?<\/object>/g)) {
      const typ = /type="(\d+)"/.exec(xml)[1];
      const kod = symboly.get(/symbol="(\d+)"/.exec(xml)[1]);
      const souradnice = /<coords count="\d+">([^<]*)</.exec(xml)[1];
      const body = souradnice.split(';').filter((s) => s.trim()).map((s) => {
        const [x, y, f = 0] = s.trim().split(/\s+/).map(Number);
        return { x, y, f };
      });
      objekty.push({ index: objekty.length, cast, typ, kod, body, xml });
    }
  }
  const zapis = (vysledne) => {
    let [ven, pozice] = ['', 0];
    casti.forEach((c, i) => {
      const xml = vysledne.filter((o) => o.cast === i).map((o) => o.xml);
      ven += `${text.slice(pozice, c.od)}<objects count="${xml.length}">\n${xml.join('\n')}\n</objects>`;
      pozice = c.do;
    });
    return ven + text.slice(pozice);
  };
  return { objekty, zapis, symboly };
}

/** Objekt s novými souřadnicemi; ostatní vlastnosti (symbol, vzor) zůstanou. */
export function sBody(o, body) {
  const text = body.map((b) => `${Math.round(b.x)} ${Math.round(b.y)}${b.f ? ` ${b.f}` : ''};`).join('');
  return { ...o, body, xml: o.xml.replace(/<coords count="\d+">[^<]*</, () => `<coords count="${body.length}">${text}<`) };
}

/** Části objektu (obrys a díry, nebo čára) jako lomené čáry [{X, Y}], křivky rozložené na úsečky. */
export function lomene(body) {
  const casti = [];
  let cast = [];
  for (let i = 0; i < body.length; i++) {
    const b = body[i];
    cast.push({ X: b.x, Y: b.y });
    if (b.f & KRIVKA && i + 3 < body.length) {
      const [p, q, r] = [body[i + 1], body[i + 2], body[i + 3]];
      const n = Math.max(2, Math.min(40, Math.ceil((delkaUseku(b, p) + delkaUseku(p, q) + delkaUseku(q, r)) / DILEK)));
      for (let k = 1; k < n; k++) {
        const [t, s] = [k / n, 1 - k / n];
        const [a, c, d, e] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
        cast.push({ X: Math.round(a * b.x + c * p.x + d * q.x + e * r.x), Y: Math.round(a * b.y + c * p.y + d * q.y + e * r.y) });
      }
      i += 2;
    } else if (b.f & DIRA) {
      casti.push(cast);
      cast = [];
    }
  }
  if (cast.length) casti.push(cast);
  return casti;
}

const delkaUseku = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const vzdalenost = (a, b) => Math.hypot(b.X - a.X, b.Y - a.Y);
export const delkaCary = (c) => c.reduce((s, b, i) => (i ? s + vzdalenost(c[i - 1], b) : 0), 0);

export function mezeCest(cesty) {
  const m = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of cesty) {
    for (const b of c) {
      if (b.X < m.x0) m.x0 = b.X;
      if (b.X > m.x1) m.x1 = b.X;
      if (b.Y < m.y0) m.y0 = b.Y;
      if (b.Y > m.y1) m.y1 = b.Y;
    }
  }
  return m;
}

function bodVObrysu(b, c) {
  let uvnitr = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    if ((c[i].Y > b.Y) !== (c[j].Y > b.Y) && b.X < ((c[j].X - c[i].X) * (b.Y - c[i].Y)) / (c[j].Y - c[i].Y) + c[i].X) uvnitr = !uvnitr;
  }
  return uvnitr;
}
const bodVPlose = (b, cesty) => cesty.reduce((u, c) => u !== bodVObrysu(b, c), false);

/** Rychlý dotaz „leží bod v některé z ploch?“ pro mnoho bodů. */
export function indexPloch(kusy) {
  const mrizka = new Mrizka(5000);
  for (const k of kusy) mrizka.vloz(mezeCest([k[0]]), k);
  return (b) => [...mrizka.hledej(b, 0)].some((k) => bodVPlose(b, k));
}

/** Vzdálenost bodu od úsečky. */
function odUsecky(p, a, b) {
  const [dx, dy] = [b.X - a.X, b.Y - a.Y];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.X - a.X) * dx + (p.Y - a.Y) * dy) / l2)) : 0;
  return Math.hypot(a.X + t * dx - p.X, a.Y + t * dy - p.Y);
}

/** Body na čáře po stejných vzdálenostech. */
export function navzorkuj(c, krok) {
  const ven = [c[0]];
  let zbyva = krok;
  for (let i = 1; i < c.length; i++) {
    let [a, l] = [c[i - 1], vzdalenost(c[i - 1], c[i])];
    while (l >= zbyva) {
      a = { X: a.X + ((c[i].X - a.X) * zbyva) / l, Y: a.Y + ((c[i].Y - a.Y) * zbyva) / l };
      ven.push(a);
      l -= zbyva;
      zbyva = krok;
    }
    zbyva -= l;
  }
  return ven;
}

/** Konvexní obal bodů. */
export function obal(body) {
  const b = [...body].sort((p, q) => p.X - q.X || p.Y - q.Y);
  const pulka = (rada) => {
    const h = [];
    for (const p of rada) {
      while (h.length > 1 && (h.at(-1).X - h.at(-2).X) * (p.Y - h.at(-2).Y) - (h.at(-1).Y - h.at(-2).Y) * (p.X - h.at(-2).X) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...pulka(b), ...pulka(b.reverse())];
}

/** Zjednodušení čáry (Douglas–Peucker) s největší odchylkou v tisícinách mm. */
export function zjednodus(c, odchylka) {
  const nechat = new Set([0, c.length - 1]);
  const fronta = [[0, c.length - 1]];
  while (fronta.length) {
    const [a, b] = fronta.pop();
    let [nej, d] = [-1, odchylka];
    for (let i = a + 1; i < b; i++) {
      const o = odUsecky(c[i], c[a], c[b]);
      if (o > d) [nej, d] = [i, o];
    }
    if (nej > 0) { nechat.add(nej); fronta.push([a, nej], [nej, b]); }
  }
  return c.filter((_, i) => nechat.has(i));
}

/** Mřížka pro hledání toho, co leží poblíž. */
export class Mrizka {
  constructor(bunka = 2000) {
    this.bunka = bunka;
    this.m = new Map();
  }

  vloz(meze, co) {
    const b = this.bunka;
    for (let i = Math.floor(meze.x0 / b); i <= Math.floor(meze.x1 / b); i++) {
      for (let j = Math.floor(meze.y0 / b); j <= Math.floor(meze.y1 / b); j++) {
        const k = `${i}|${j}`;
        if (!this.m.has(k)) this.m.set(k, []);
        this.m.get(k).push(co);
      }
    }
  }

  vlozCaru(cara, co) {
    for (let i = 1; i < cara.length; i++) this.vloz(mezeCest([[cara[i - 1], cara[i]]]), { a: cara[i - 1], b: cara[i], co });
  }

  hledej({ X, Y }, r) {
    const [b, nalezene] = [this.bunka, new Set()];
    for (let i = Math.floor((X - r) / b); i <= Math.floor((X + r) / b); i++) {
      for (let j = Math.floor((Y - r) / b); j <= Math.floor((Y + r) / b); j++) {
        for (const co of this.m.get(`${i}|${j}`) || []) nalezene.add(co);
      }
    }
    return nalezene;
  }

  vzdalenostUseku(bod, u) { return odUsecky(bod, u.a, u.b); }

  /** Nejbližší čára do vzdálenosti r, které vyhovuje podmínka. */
  nejblizsi(bod, r, podminka = () => true) {
    let nej = null;
    for (const u of this.hledej(bod, r)) {
      if (!podminka(u.co)) continue;
      const d = odUsecky(bod, u.a, u.b);
      if (d <= r && (!nej || d < nej.d)) nej = { d, co: u.co };
    }
    return nej;
  }
}

/** Plošné operace knihovnou Clipper, kterou má v sobě balíček omapa (lib/esm/clipper.js). */
export function pripravPlochy(C) {
  const { ctUnion, ctDifference } = C.ClipType;
  const proved = (druh, a, b = [], vyplneni = C.PolyFillType.pftNonZero) => {
    const c = new C.Clipper();
    c.AddPaths(a, C.PolyType.ptSubject, true);
    if (b.length) c.AddPaths(b, C.PolyType.ptClip, true);
    const ven = new C.Paths();
    c.Execute(druh, ven, vyplneni, C.PolyFillType.pftNonZero);
    return ven;
  };
  const posun = (cesty, d, ostre = false) => {
    const o = new C.ClipperOffset(2, 5);
    o.AddPaths(cesty, ostre ? C.JoinType.jtMiter : C.JoinType.jtRound, C.EndType.etClosedPolygon);
    const ven = new C.Paths();
    o.Execute(ven, d);
    return ven;
  };
  const obsah = (cesty) => cesty.reduce((s, c) => s + C.Clipper.Area(c), 0);
  /** Rozdělí cesty na samostatné plochy [vnější obrys, …díry]. */
  const kusy = (cesty) => {
    const vnejsi = cesty.filter((c) => C.Clipper.Orientation(c)).map((c) => ({ c, plocha: C.Clipper.Area(c), meze: mezeCest([c]), diry: [] }));
    const mrizka = new Mrizka(10_000);
    vnejsi.forEach((v) => mrizka.vloz(v.meze, v));
    for (const d of cesty.filter((c) => !C.Clipper.Orientation(c))) {
      const stred = { X: (d[0].X + d[1].X) / 2, Y: (d[0].Y + d[1].Y) / 2 };
      const kandidati = [...mrizka.hledej(d[0], 1)].filter((v) => bodVObrysu(d[0], v.c) || bodVObrysu(stred, v.c));
      kandidati.sort((a, b) => a.plocha - b.plocha)[0]?.diry.push(d);
    }
    return vnejsi.map((v) => [v.c, ...v.diry]);
  };
  return {
    // Obrys a díry objektu nemusí být v souboru orientované, proto sudá–lichá výplň.
    plocha: (cesty) => proved(ctUnion, cesty, [], C.PolyFillType.pftEvenOdd),
    // Plochy na sebe přesně navazují a na společných hranách je Clipper extrémně pomalý, proto se
    // napřed o 3 tisíciny mm překryjí a výsledek se zase zmenší.
    sjednot: (cesty) => posun(posun(cesty, 3, true), -3, true),
    odecti: (a, b) => proved(ctDifference, a, b),
    uzavri: (a, r) => posun(posun(a, r), -r),
    posun, obsah, kusy,
  };
}
