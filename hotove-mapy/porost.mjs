/**
 * Paseky a mladý porost v lese podle výšky porostu: povrch (DMP z leteckých snímků) minus terén (DMR 5G), obojí ČÚZK.
 * Ze snímků je vidět jen vršek stromů. Vyšší les proto zůstává bílý, i když v něm může být hustý podrost.
 * Hranice zelené jsou změřené na terénních mapách: les do 10 m s rovným vrškem je v nich zelený asi z 80 %,
 * vyšší nebo rozvolněný už často ne. Výjimkou je les, který podle laserového DMP 1G (2009 až 2013) nedávno vyrostl,
 * ten bývá hustý i nad 10 m.
 */
const SLUZBA = 'https://ags.cuzk.cz/arcgis2/rest/services';
const KROK = 2; // m
const RADKU = 500; // na dotaz, služba dovolí 4100 řádků a asi 8 milionů bodů
const OKNO = 2; // průměr z okna 2 × 2 + 1 bodů, tedy 10 m
const DO_PASEKY = 1.5; // m
const DO_MLAZI = 8; // m, hustý mladý porost
const DO_TYCKOVINY = 10; // m, vyšší souvislý porost už bývá průběžný
const KOLISANI = 3; // m, směrodatná odchylka výšky v okně 14 m; víc mají rozvolněné porosty a okraje vysokého lesa
const OKNO_KOLISANI = 3; // bodů
const MLADY_LES = { od: 9, do: 18, driv: 4, kolisani: 4 }; // m, dnešní výška, největší výška v DMP 1G (bory na písku, které tehdy měly víc, jsou dnes průběžné) a kolísání
const OKNO_DRUHU = 8; // bodů, mlází od tyčkoviny odliší výška v širším okolí, ať se plochy nedrobí
const ZAPLNENI = 0.95; // zelená smí mít v čtverci 18 × 18 m pár bodů mimo rozmezí
const PREDEL = 3.75; // m, okraj mezi pasekou a mlázím
const POLOMER = 4; // bodů, užší pruhy podél cest a okrajů lesa zmizí
const DORUST = 3; // bodů, o kolik se plochy vrátí do odstraněných okrajů
const MIN_PLOCHA = 600; // m²
const MIN_DIRA = 400; // m²
const TOLERANCE = 0.8; // m, zjednodušení obrysu

/** Za státní hranicí vrací služba místo prázdna i nesmyslná čísla přes milion, ta by rozbila všechny součty v okně. */
export const jeVyska = (v) => v > 0 && v < 2000;

const PASEKA = 1;
const MLAZI = 2;
const TYCKOVINA = 3;
const SYMBOL = { [PASEKA]: '403', [MLAZI]: '408', [TYCKOVINA]: '406' };

/** Výšky ze služby ČÚZK v mřížce { minX, maxY, sirka, vyska }. Kde data nejsou, je NaN. */
async function stahniVysky(sluzba, m, stahni, nactiTiff) {
  const vysky = new Float32Array(m.sirka * m.vyska);
  for (let radek = 0; radek < m.vyska; radek += RADKU) {
    const h = Math.min(RADKU, m.vyska - radek);
    const horni = m.maxY - radek * KROK;
    const tiff = nactiTiff(await stahni(`${SLUZBA}/${sluzba}/ImageServer/exportImage?${new URLSearchParams({
      bbox: [m.minX, horni - h * KROK, m.minX + m.sirka * KROK, horni].join(','), bboxSR: '5514', imageSR: '5514',
      size: `${m.sirka},${h}`, format: 'tiff', pixelType: 'F32', noData: '-9999', interpolation: 'RSP_BilinearInterpolation',
      compression: 'None', f: 'image',
    })}`));
    if (tiff.sirka !== m.sirka || tiff.vyska !== h) throw new Error(`${sluzba}: nečekaná velikost rastru`);
    for (let i = 0; i < tiff.hodnoty.length; i++) {
      vysky[radek * m.sirka + i] = jeVyska(tiff.hodnoty[i]) ? tiff.hodnoty[i] : NaN;
    }
  }
  return vysky;
}

/** Součty v čtvercovém okně, za okrajem mřížky nic není. */
export function soucetOkna(hodnota, { sirka, vyska }, r) {
  const w = sirka + 1;
  const s = new Float64Array(w * (vyska + 1));
  for (let y = 0; y < vyska; y++) {
    for (let x = 0, radek = 0; x < sirka; x++) {
      radek += hodnota(y * sirka + x);
      s[(y + 1) * w + x + 1] = s[y * w + x + 1] + radek;
    }
  }
  return (i) => {
    const [x, y] = [i % sirka, Math.floor(i / sirka)];
    const [x1, x2, y1, y2] = [Math.max(0, x - r), Math.min(sirka, x + r + 1), Math.max(0, y - r), Math.min(vyska, y + r + 1)];
    return s[y2 * w + x2] - s[y1 * w + x2] - s[y2 * w + x1] + s[y1 * w + x1];
  };
}

/** Body, jejichž střed leží v některé z ploch. Plocha je seznam obrysů [x1, y1, …], další obrysy jsou díry. */
export function maskaPloch(plochy, m) {
  const maska = new Uint8Array(m.sirka * m.vyska);
  for (const obrysy of plochy) {
    const pruseciky = new Map();
    for (const b of obrysy) {
      for (let i = 0; i < b.length; i += 2) {
        const j = (i + 2) % b.length;
        const [x1, y1, x2, y2] = [b[i], b[i + 1], b[j], b[j + 1]];
        const [dole, nahore] = [Math.min(y1, y2), Math.max(y1, y2)];
        const od = Math.max(0, Math.ceil((m.maxY - nahore) / KROK - 0.5));
        for (let r = od; r < m.vyska; r++) {
          const y = m.maxY - (r + 0.5) * KROK;
          if (y <= dole) break;
          if (y > nahore) continue;
          if (!pruseciky.has(r)) pruseciky.set(r, []);
          pruseciky.get(r).push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
    }
    for (const [r, xs] of pruseciky) {
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const od = Math.max(0, Math.ceil((xs[i] - m.minX) / KROK - 0.5));
        const po = Math.min(m.sirka, Math.ceil((xs[i + 1] - m.minX) / KROK - 0.5));
        if (od < po) maska.fill(1, r * m.sirka + od, r * m.sirka + po);
      }
    }
  }
  return maska;
}

/** Výška porostu, ve které má nedávno vyrostlý les výšku tyčkoviny, aby ho rozdelPorost nakreslil zeleně. */
export function snizMladyLes(vyskaPorostu, driv, m) {
  const prumerVOkne = (vysky, r, mocnina = 1) => {
    const soucet = soucetOkna((i) => Math.max(0, vysky[i] || 0) ** mocnina, m, r);
    const platnych = soucetOkna((i) => (Number.isNaN(vysky[i]) ? 0 : 1), m, r);
    return (i) => soucet(i) / platnych(i); // bez dat NaN
  };
  const dnes = prumerVOkne(vyskaPorostu, OKNO);
  const tehdy = prumerVOkne(driv, OKNO);
  const stred = prumerVOkne(vyskaPorostu, OKNO_KOLISANI);
  const ctverce = prumerVOkne(vyskaPorostu, OKNO_KOLISANI, 2);
  return vyskaPorostu.map((h, i) => (dnes(i) >= MLADY_LES.od && dnes(i) < MLADY_LES.do && tehdy(i) < MLADY_LES.driv
    && ctverce(i) - stred(i) ** 2 < MLADY_LES.kolisani ** 2 ? MLADY_LES.od : h));
}

/** Třída každého bodu: 0 nic, 1 paseka, 2 mlází, 3 tyčkovina. Úzké pruhy a okraje jsou pryč. */
export function rozdelPorost(vyskaPorostu, les, m) {
  const pocet = m.sirka * m.vyska;
  const soucet = soucetOkna((i) => Math.max(0, vyskaPorostu[i] || 0), m, OKNO);
  const platnych = soucetOkna((i) => (Number.isNaN(vyskaPorostu[i]) ? 0 : 1), m, OKNO);
  const prumer = new Float32Array(pocet);
  for (let i = 0; i < pocet; i++) prumer[i] = platnych(i) ? soucet(i) / platnych(i) : NaN;

  const metry = (i) => Math.max(0, vyskaPorostu[i] || 0);
  const soucetVysek = soucetOkna(metry, m, OKNO_KOLISANI);
  const soucetCtvercu = soucetOkna((i) => metry(i) ** 2, m, OKNO_KOLISANI);
  const bodu = soucetOkna(() => 1, m, OKNO_KOLISANI);
  const rovny = (i) => soucetCtvercu(i) / bodu(i) - (soucetVysek(i) / bodu(i)) ** 2 < KOLISANI ** 2;

  const tridy = new Uint8Array(pocet);
  const zelena = (i) => prumer[i] >= DO_PASEKY && prumer[i] < DO_TYCKOVINY;
  const patri = { [PASEKA]: (i) => prumer[i] < DO_PASEKY, [MLAZI]: (i) => zelena(i) && rovny(i) };
  const plneOkno = (2 * POLOMER + 1) ** 2;
  for (const trida of [MLAZI, PASEKA]) {
    const je = (i) => (les[i] && patri[trida](i) ? 1 : 0);
    const uvnitr = soucetOkna(je, m, POLOMER);
    const potreba = trida === PASEKA ? plneOkno : ZAPLNENI * plneOkno;
    const jadro = new Uint8Array(pocet);
    for (let i = 0; i < pocet; i++) jadro[i] = uvnitr(i) >= potreba ? 1 : 0;
    const okoli = soucetOkna((i) => jadro[i], m, POLOMER);
    for (let i = 0; i < pocet; i++) if (les[i] && okoli(i)) tridy[i] = trida;
  }
  for (let kolo = 0; kolo < DORUST; kolo++) {
    const pred = tridy.slice();
    for (let i = 0; i < pocet; i++) {
      if (pred[i] || !les[i] || !(prumer[i] < DO_TYCKOVINY)) continue;
      const x = i % m.sirka;
      const vedle = (trida) => (x && pred[i - 1] === trida) || (x + 1 < m.sirka && pred[i + 1] === trida)
        || pred[i - m.sirka] === trida || pred[i + m.sirka] === trida;
      if (prumer[i] < PREDEL && vedle(PASEKA)) tridy[i] = PASEKA;
      else if (zelena(i) && vedle(MLAZI)) tridy[i] = MLAZI;
    }
  }
  return rozlisZelenou(tridy, prumer, m);
}

/** Vyšší část zelené označí jako tyčkovinu. Kousky menší než MIN_PLOCHA připojí k druhé zelené, pokud s ní sousedí. */
function rozlisZelenou(tridy, prumer, m) {
  const jeZelena = (i) => (tridy[i] === MLAZI ? 1 : 0);
  const vysky = soucetOkna((i) => (jeZelena(i) ? prumer[i] : 0), m, OKNO_DRUHU);
  const pocty = soucetOkna(jeZelena, m, OKNO_DRUHU);
  const vysledek = tridy.slice();
  for (let i = 0; i < tridy.length; i++) if (jeZelena(i) && vysky(i) >= DO_MLAZI * pocty(i)) vysledek[i] = TYCKOVINA;

  const hotovo = new Uint8Array(tridy.length);
  for (let start = 0; start < tridy.length; start++) {
    const trida = vysledek[start];
    if (trida < MLAZI || hotovo[start]) continue;
    const druha = trida === MLAZI ? TYCKOVINA : MLAZI;
    const kus = [start];
    hotovo[start] = 1;
    let sousedi = false;
    for (let n = 0; n < kus.length; n++) {
      const x = kus[n] % m.sirka;
      for (const j of [x ? kus[n] - 1 : -1, x + 1 < m.sirka ? kus[n] + 1 : -1, kus[n] - m.sirka, kus[n] + m.sirka]) {
        if (j < 0 || j >= tridy.length) continue;
        if (vysledek[j] === druha) sousedi = true;
        else if (vysledek[j] === trida && !hotovo[j]) { hotovo[j] = 1; kus.push(j); }
      }
    }
    if (sousedi && kus.length * KROK * KROK < MIN_PLOCHA) for (const i of kus) vysledek[i] = druha;
  }
  return vysledek;
}

export const obsah = (b) => {
  let s = 0;
  for (let i = 0; i < b.length; i += 2) {
    const j = (i + 2) % b.length;
    s += b[i] * b[j + 1] - b[j] * b[i + 1];
  }
  return s / 2;
};

/** Obrysy souvislých ploch jedné třídy v bodech mřížky: [{ obrysy: [vnější, …díry] }]. */
export function obtahni(tridy, trida, { sirka, vyska }) {
  const je = (x, y) => x >= 0 && y >= 0 && x < sirka && y < vyska && tridy[y * sirka + x] === trida;
  const skupina = new Int32Array(sirka * vyska);
  const plochy = [];
  for (let start = 0; start < skupina.length; start++) {
    if (tridy[start] !== trida || skupina[start]) continue;
    const cislo = plochy.length + 1;
    const fronta = [start];
    skupina[start] = cislo;
    const hrany = new Map(); // začátek → konce, plocha je po pravé ruce ve směru hrany (osa y dolů)
    const hrana = (x1, y1, x2, y2) => {
      const k = y1 * (sirka + 1) + x1;
      if (!hrany.has(k)) hrany.set(k, []);
      hrany.get(k).push([x2, y2]);
    };
    while (fronta.length) {
      const i = fronta.pop();
      const [x, y] = [i % sirka, Math.floor(i / sirka)];
      for (const [dx, dy, ...h] of [[0, -1, 0, 0, 1, 0], [1, 0, 1, 0, 1, 1], [0, 1, 1, 1, 0, 1], [-1, 0, 0, 1, 0, 0]]) {
        if (!je(x + dx, y + dy)) {
          hrana(x + h[0], y + h[1], x + h[2], y + h[3]);
          continue;
        }
        const soused = (y + dy) * sirka + x + dx;
        if (!skupina[soused]) {
          skupina[soused] = cislo;
          fronta.push(soused);
        }
      }
    }
    const obrysy = [];
    for (const [klic, konce] of hrany) {
      while (konce.length) {
        const [x0, y0] = [klic % (sirka + 1), Math.floor(klic / (sirka + 1))];
        const body = [x0, y0];
        let [x, y] = konce.pop();
        let smer = [x - x0, y - y0];
        while (x !== x0 || y !== y0) {
          body.push(x, y);
          const dalsi = hrany.get(y * (sirka + 1) + x);
          // V rohu, kde se plocha sama sebe jen dotýká, zahne doprava a zůstane u stejného bodu.
          let k = dalsi.findIndex(([a, b]) => a - x === -smer[1] && b - y === smer[0]);
          if (k < 0) k = 0;
          const [a, b] = dalsi.splice(k, 1)[0];
          smer = [a - x, b - y];
          [x, y] = [a, b];
        }
        obrysy.push(body);
      }
    }
    obrysy.sort((a, b) => Math.abs(obsah(b)) - Math.abs(obsah(a)));
    plochy.push(obrysy);
  }
  return plochy;
}

/** Zaoblí schody mřížky klouzavým průměrem po obvodu. */
export function vyhlad(b) {
  let body = b;
  for (let kolo = 0; kolo < 2; kolo++) {
    const n = body.length / 2;
    body = body.map((_, i) => {
      let s = 0;
      for (let k = -2; k <= 2; k++) s += body[2 * ((Math.floor(i / 2) + k + n) % n) + (i % 2)];
      return s / 5;
    });
  }
  return body;
}

/** Douglas–Peucker pro uzavřený obrys, rozdělený v bodě nejdál od začátku. */
export function zjednodus(b, tolerance) {
  const n = b.length / 2;
  const bod = (i) => [b[2 * (i % n)], b[2 * (i % n) + 1]];
  const ponechat = new Set([0]);
  let dal = 0;
  for (let i = 1; i < n; i++) {
    if (Math.hypot(b[2 * i] - b[0], b[2 * i + 1] - b[1]) > Math.hypot(b[2 * dal] - b[0], b[2 * dal + 1] - b[1])) dal = i;
  }
  ponechat.add(dal);
  const useky = [[0, dal], [dal, n]];
  while (useky.length) {
    const [od, po] = useky.pop();
    const [[x1, y1], [x2, y2]] = [bod(od), bod(po)];
    const delka = Math.hypot(x2 - x1, y2 - y1);
    let [nejvic, kde] = [tolerance, -1];
    for (let i = od + 1; i < po; i++) {
      const [x, y] = bod(i);
      const d = delka ? Math.abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / delka : Math.hypot(x - x1, y - y1);
      if (d > nejvic) [nejvic, kde] = [d, i];
    }
    if (kde >= 0) {
      ponechat.add(kde);
      useky.push([od, kde], [kde, po]);
    }
  }
  return [...ponechat].sort((x, y) => x - y).flatMap(bod);
}

/** Plochy do mapy z tříd bodů. */
export function plochyPorostu(tridy, m) {
  const prvky = [];
  for (const trida of [PASEKA, TYCKOVINA, MLAZI]) {
    for (const [vnejsi, ...diry] of obtahni(tridy, trida, m)) {
      const metru = (b) => Math.abs(obsah(b)) * KROK * KROK;
      if (metru(vnejsi) < MIN_PLOCHA) continue;
      const obrysy = [vnejsi, ...diry.filter((d) => metru(d) >= MIN_DIRA)]
        .map((b) => zjednodus(vyhlad(b.map((h, i) => (i % 2 ? m.maxY - h * KROK : m.minX + h * KROK))), TOLERANCE))
        .filter((b) => b.length >= 6);
      if (obrysy.length) prvky.push({ typ: 'plocha', kod: SYMBOL[trida], obrysy });
    }
  }
  return prvky;
}

/**
 * @param {object} o území v S-JTSK
 * @param {number[][][]} les plochy lesa ze ZABAGED
 * @param {number[][][]} mimo plochy, kam se porost nekreslí, například zahrady chat v lese
 * @param {{ stahni: Function, nactiTiff: Function }} p stahni(adresa) vrátí ArrayBuffer
 */
export async function porostVLese(o, les, mimo, { stahni, nactiTiff }) {
  const m = { minX: o.minX, maxY: o.maxY, sirka: Math.floor((o.maxX - o.minX) / KROK), vyska: Math.floor((o.maxY - o.minY) / KROK) };
  const povrch = await stahniVysky('dmp', m, stahni, nactiTiff);
  const teren = await stahniVysky('dmr5g', m, stahni, nactiTiff);
  const maska = maskaPloch(les, m);
  maskaPloch(mimo, m).forEach((je, i) => { if (je) maska[i] = 0; });
  const vyskaPorostu = povrch.map((h, i) => h - teren[i]);
  const bezDat = vyskaPorostu.reduce((s, h, i) => s + (maska[i] && Number.isNaN(h) ? 1 : 0), 0);
  if (bezDat > 0.05 * maska.reduce((s, h) => s + h, 0)) throw new Error('výška porostu nepokrývá celý les');
  let vysky = vyskaPorostu;
  try {
    const drivejsi = await stahniVysky('dmp1g', m, stahni, nactiTiff);
    vysky = snizMladyLes(vyskaPorostu, drivejsi.map((h, i) => h - teren[i]), m);
  } catch (chyba) {
    console.error(`::warning::Zelená je bez nedávno vyrostlého lesa (${chyba.message})`);
  }
  return plochyPorostu(rozdelPorost(vysky, maska, m), m);
}
