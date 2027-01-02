/**
 * Druh mapy embarga (sprint, nebo les), její interval vrstevnic a měřítko. Rozhoduje první zdroj, který hodnotu zná:
 *   mapa    – mapa ohlášená na mapovém portálu ke stejnému závodu
 *   oris    – popis mapy u závodu v ORISu
 *   starsi  – nejnovější mapa stejného druhu ze stejného prostoru na portálu
 *   vychozi – sprint 2 m, les 5 m a 1:10 000
 */
const PORTAL = 'https://mapy.ceskyorientak.cz/api/select';
const ORIS = 'https://oris.ceskyorientak.cz/API/';
const UROVNE = '1,2,3,7,8,9,10,12,14,16,17'; // stejné jako v web/aktualizace.php
const DRUHY = {
  sprint: {
    intervaly: { 2: 2, 2.5: 2.5 }, // interval ve zdroji → interval mapy
    vychozi: 2,
    starsi: "map_sport = 'sprint' AND scale >= 3000 AND scale <= 5000 AND equidistance IN (2, 2.5)",
  },
  les: {
    intervaly: { 2: 2.5, 2.5: 2.5, 5: 5 },
    vychozi: 5,
    starsi: "map_sport = 'foot' AND scale >= 7500 AND scale <= 15000 AND equidistance IN (2, 2.5, 5)",
  },
};
const MIN_PREKRYV = 0.3; // podíl menšího z obou obrysů
const SPRINT_V_ORISU = ['SP', 'KO', 'SR']; // sprint, knock-out sprint, sprintové štafety
const MALY_PROSTOR = 1.5; // km², obvyklá velikost sprintu, podle ní se poznají prohozená embarga
const MAX_SPRINT = 5; // km², větší prostor by se i s okrajem nemusel vejít do 10 km² Sprintovky

async function stahni(adresa) {
  const odpoved = await fetch(adresa, {
    headers: { 'User-Agent': 'EmbargaBot/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(60_000),
  });
  if (!odpoved.ok) throw new Error(`${new URL(adresa).host}: HTTP ${odpoved.status}`);
  return odpoved.json();
}

async function portal(sloupce, podminka) {
  const dotaz = new URLSearchParams([...sloupce.map((s) => ['select[]', s]), ['where', podminka]]);
  const { status, data } = await stahni(`${PORTAL}?${dotaz}`);
  if (status !== 'success' || !Array.isArray(data)) throw new Error('Portál vrátil neočekávanou odpověď.');
  return data;
}

async function oris(metoda, parametry) {
  const { Status, Data } = await stahni(`${ORIS}?${new URLSearchParams({ format: 'json', method: metoda, ...parametry })}`);
  if (Status !== 'OK') throw new Error('ORIS vrátil neočekávanou odpověď.');
  return Data;
}

/** Interval z popisu mapy, například „1:4 000, e = 2,5 m“. Když jich popis uvádí víc, nejde poznat, který platí. */
export function intervalZTextu(text, druh = 'sprint') {
  const vzor = /(?<!\p{L})(?:e|ekv\.?|ekvidistance|interval(?: vrstevnic)?|vrstevnice(?: po)?)\s*[=:–-]?\s*(\d+(?:[.,]\d+)?)(?![\d.,]*\d)/giu;
  const nalezene = new Set([...String(text || '').matchAll(vzor)].map((m) => Number(m[1].replace(',', '.'))));
  const [interval] = nalezene;
  return nalezene.size === 1 ? DRUHY[druh].intervaly[interval] ?? null : null;
}

/** Lesní mapa se kreslí v 1:15 000, nebo v 1:10 000 (z ní vznikají zvětšením i mapy 1:7 500). */
const lesniMeritko = (m) => (m >= 7500 && m <= 15000 ? (m === 15000 ? 15000 : 10000) : null);

/** Měřítko lesní mapy z popisu, například „1 : 10 000“. Když jich popis uvádí víc různých, neplatí žádné. */
export function meritkoZTextu(text) {
  const nalezena = new Set([...String(text || '').matchAll(/1\s*:\s*(\d{1,2})[ .\u00a0]?(\d{3})(?!\d)/g)]
    .map((m) => lesniMeritko(Number(m[1] + m[2]))));
  return nalezena.size === 1 ? [...nalezena][0] : null;
}

function plochaKm2(obrys) {
  const kx = 111.32 * Math.cos((obrys[0][1] * Math.PI) / 180);
  return Math.abs(obrys.reduce((s, [x, y], i) => {
    const [x2, y2] = obrys[(i + 1) % obrys.length];
    return s + x * y2 - x2 * y;
  }, 0) / 2) * kx * 111.2;
}

const slova = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function shodaNazvu(embargo, zavod) {
  const nalezena = new Set(slova(zavod.Name));
  return slova(embargo.nazev).filter((s) => nalezena.has(s)).length;
}

/** Závody v ORISu: stejný klub jako embargo, daný den, nejpodobnější název. */
async function zavodyVOrisu(embargo, datum = embargo.do) {
  const den = Object.values(await oris('getEventList', { all: 1, datefrom: datum, dateto: datum, level: UROVNE }));
  const kandidati = den.filter((z) => z.Sport?.ID === '1' && z.Cancelled !== '1'
    && [z.Org1?.Abbr, z.Org2?.Abbr].includes(embargo.klub));
  const nejvic = Math.max(...kandidati.map((z) => shodaNazvu(embargo, z)));
  const zavody = [];
  for (const zavod of kandidati.filter((z) => shodaNazvu(embargo, z) === nejvic).slice(0, 3)) {
    zavody.push(await oris('getEvent', { id: zavod.ID }));
  }
  return zavody;
}

const jeMaly = (embargo) => plochaKm2(embargo.obrys) <= MALY_PROSTOR;
const jeSprintVOrisu = (zavod) => SPRINT_V_ORISU.includes(zavod.Discipline?.ShortName);

/**
 * Embarga víkendu jsou někdy na portálu proti ORISu prohozená: malý prostor má den lesního závodu a velký den sprintu.
 * Pozná se to podle embarga stejného klubu o den vedle, kterému nesedí velikost opačně. Vrátí závody, ke kterým prostor patří.
 */
async function opravProhozene(embargo, embarga, zavody) {
  const maly = jeMaly(embargo);
  if (zavody.some(jeSprintVOrisu) === maly) return zavody;
  for (const posun of [-1, 1]) {
    const datum = new Date(Date.parse(embargo.do) + posun * 86_400_000).toISOString().slice(0, 10);
    const tehoDne = embarga.filter((e) => e.klub === embargo.klub && e.do === datum);
    if (!tehoDne.length || tehoDne.some((e) => jeMaly(e) === maly)) continue;
    const vedle = (await zavodyVOrisu(embargo, datum)).filter((z) => jeSprintVOrisu(z) === maly);
    if (vedle.length) return vedle;
  }
  return zavody;
}

function bodUvnitr([x, y], obrys) {
  let uvnitr = false;
  for (let i = 0, j = obrys.length - 1; i < obrys.length; j = i++) {
    const [[x1, y1], [x2, y2]] = [obrys[i], obrys[j]];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) uvnitr = !uvnitr;
  }
  return uvnitr;
}

function meze(obrys) {
  const [xs, ys] = [obrys.map((p) => p[0]), obrys.map((p) => p[1])];
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

/** Jaká část obrysu a leží v obrysu b, odhadnutá mřížkou bodů. */
function podilUvnitr(a, b) {
  const N = 30;
  const [x0, x1, y0, y1] = meze(a);
  let [vsech, spolecnych] = [0, 0];
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      const bod = [x0 + ((x1 - x0) * (i + 0.5)) / N, y0 + ((y1 - y0) * (k + 0.5)) / N];
      if (!bodUvnitr(bod, a)) continue;
      vsech++;
      if (bodUvnitr(bod, b)) spolecnych++;
    }
  }
  return vsech ? spolecnych / vsech : 0;
}

/** Vrátí funkci embargo → { druh, interval, meritko, zdroj }. Když některý zdroj neodpoví, funkce vyhodí chybu. */
export async function pripravParametry(embarga, jeSprint) {
  const cisla = embarga.map((e) => Number(e.id));
  const zavodPortalu = new Map((await portal(['id', 'oris_event_id'], `id IN (${cisla})`)).map((e) => [e.id, e.oris_event_id]));
  const zavody = [...zavodPortalu.values()].filter(Number.isInteger);
  const ohlasene = zavody.length ? (await portal(
    ['id', 'oris_event_id', 'equidistance', 'scale', 'map_sport'],
    `oris_event_id IN (${zavody}) AND state NOT IN ('non_map', 'removed')`,
  )) : [];

  const starsi = {};
  const nactiStarsi = async (druh) => (await portal(
    ['id', 'year', 'equidistance', 'scale', 'shape_json'],
    `${DRUHY[druh].starsi} AND year >= 2000 AND state NOT IN ('non_map', 'removed')`,
  )).map((m) => ({ ...m, obrys: (typeof m.shape_json === 'string' ? JSON.parse(m.shape_json) : m.shape_json || []).map(([lat, lon]) => [lon, lat]) }))
    .filter((m) => m.obrys.length > 2)
    .map((m) => ({ ...m, meze: meze(m.obrys) }))
    .sort((a, b) => b.year - a.year || b.id - a.id);

  return async (embargo) => {
    const zavod = zavodPortalu.get(embargo.id);
    const mapy = zavod ? ohlasene.filter((m) => m.oris_event_id === zavod).sort((a, b) => b.id - a.id) : [];
    let zavody = await zavodyVOrisu(embargo);
    if (!mapy.length && !jeSprint(embargo)) zavody = await opravProhozene(embargo, embarga, zavody);
    // Portál vede sprinty někdy jako běžný OB, disciplína v ORISu má proto přednost.
    const druh = jeSprint(embargo) || mapy.some((m) => m.map_sport === 'sprint')
      || (!mapy.length && plochaKm2(embargo.obrys) <= MAX_SPRINT && zavody.some(jeSprintVOrisu))
      ? 'sprint' : 'les';
    const { intervaly, vychozi } = DRUHY[druh];
    const zdroje = [
      ...mapy.map((m) => ({ zdroj: 'mapa', interval: intervaly[m.equidistance], meritko: lesniMeritko(m.scale) })),
      ...zavody.map((z) => ({ zdroj: 'oris', interval: intervalZTextu(z.Map, druh), meritko: meritkoZTextu(z.Map) })),
    ];
    const uplne = () => zdroje.some((z) => z.interval) && (druh === 'sprint' || zdroje.some((z) => z.meritko));
    if (!uplne()) {
      starsi[druh] ??= await nactiStarsi(druh);
      const [x0, x1, y0, y1] = meze(embargo.obrys);
      const mapa = starsi[druh].find((m) => m.meze[0] < x1 && m.meze[1] > x0 && m.meze[2] < y1 && m.meze[3] > y0
        && Math.max(podilUvnitr(m.obrys, embargo.obrys), podilUvnitr(embargo.obrys, m.obrys)) >= MIN_PREKRYV);
      if (mapa) zdroje.push({ zdroj: 'starsi', interval: intervaly[mapa.equidistance], meritko: lesniMeritko(mapa.scale) });
    }
    const { interval, zdroj } = zdroje.find((z) => z.interval) || { interval: vychozi, zdroj: 'vychozi' };
    const meritko = druh === 'sprint' ? 4000 : zdroje.find((z) => z.meritko)?.meritko || 10000;
    return { druh, interval, meritko, zdroj };
  };
}
