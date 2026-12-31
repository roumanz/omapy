/**
 * Interval vrstevnic pro mapu embarga. Sprintová mapa smí mít 2 nebo 2,5 m, rozhoduje první zdroj, který ho zná:
 *   mapa    – mapa ohlášená na mapovém portálu ke stejnému závodu
 *   oris    – popis mapy u závodu v ORISu
 *   starsi  – nejnovější sprintová mapa ze stejného prostoru na portálu
 *   vychozi – 2 m
 */
const PORTAL = 'https://mapy.ceskyorientak.cz/api/select';
const ORIS = 'https://oris.ceskyorientak.cz/API/';
const UROVNE = '1,2,3,7,8,9,10,12,14,16,17'; // stejné jako v web/aktualizace.php
const POVOLENE = [2, 2.5];
const MIN_PREKRYV = 0.3; // podíl menšího z obou obrysů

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
export function intervalZTextu(text) {
  const vzor = /(?<!\p{L})(?:e|ekv\.?|ekvidistance|interval(?: vrstevnic)?|vrstevnice(?: po)?)\s*[=:–-]?\s*(\d+(?:[.,]\d+)?)(?![\d.,]*\d)/giu;
  const nalezene = new Set([...String(text || '').matchAll(vzor)].map((m) => Number(m[1].replace(',', '.'))));
  const [interval] = nalezene;
  return nalezene.size === 1 && POVOLENE.includes(interval) ? interval : null;
}

const slova = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function shodaNazvu(embargo, zavod) {
  const nalezena = new Set(slova(zavod.Name));
  return slova(embargo.nazev).filter((s) => nalezena.has(s)).length;
}

async function zOrisu(embargo) {
  const den = Object.values(await oris('getEventList', { all: 1, datefrom: embargo.do, dateto: embargo.do, level: UROVNE }));
  const kandidati = den.filter((z) => z.Sport?.ID === '1' && z.Cancelled !== '1'
    && [z.Org1?.Abbr, z.Org2?.Abbr].includes(embargo.klub));
  const nejvic = Math.max(...kandidati.map((z) => shodaNazvu(embargo, z)));
  for (const zavod of kandidati.filter((z) => shodaNazvu(embargo, z) === nejvic).slice(0, 3)) {
    const interval = intervalZTextu((await oris('getEvent', { id: zavod.ID })).Map);
    if (interval) return interval;
  }
  return null;
}

function bodUvnitr([x, y], obrys) {
  let uvnitr = false;
  for (let i = 0, j = obrys.length - 1; i < obrys.length; j = i++) {
    const [[x1, y1], [x2, y2]] = [obrys[i], obrys[j]];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) uvnitr = !uvnitr;
  }
  return uvnitr;
}

/** Jaká část obrysu a leží v obrysu b, odhadnutá mřížkou bodů. */
function podilUvnitr(a, b) {
  const N = 30;
  const [xs, ys] = [a.map((p) => p[0]), a.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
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

/** Vrátí funkci embargo → { interval, zdroj }. Když některý zdroj neodpoví, funkce vyhodí chybu. */
export async function pripravIntervaly(embarga) {
  const cisla = embarga.map((e) => Number(e.id));
  const zavodPortalu = new Map((await portal(['id', 'oris_event_id'], `id IN (${cisla})`)).map((e) => [e.id, e.oris_event_id]));
  const zavody = [...zavodPortalu.values()].filter(Number.isInteger);
  const ohlasene = zavody.length ? (await portal(
    ['id', 'oris_event_id', 'equidistance'],
    `oris_event_id IN (${zavody}) AND state NOT IN ('non_map', 'removed')`,
  )).filter((m) => POVOLENE.includes(m.equidistance)) : [];

  let starsi;
  const nactiStarsi = async () => (await portal(
    ['id', 'year', 'equidistance', 'shape_json'],
    "map_sport = 'sprint' AND scale >= 3000 AND scale <= 5000 AND year >= 2000 AND equidistance IN (2, 2.5) AND state NOT IN ('non_map', 'removed')",
  )).map((m) => ({ ...m, obrys: (typeof m.shape_json === 'string' ? JSON.parse(m.shape_json) : m.shape_json || []).map(([lat, lon]) => [lon, lat]) }))
    .filter((m) => m.obrys.length > 2)
    .sort((a, b) => b.year - a.year || b.id - a.id);

  return async (embargo) => {
    const zavod = zavodPortalu.get(embargo.id);
    const mapa = zavod && ohlasene.filter((m) => m.oris_event_id === zavod).sort((a, b) => b.id - a.id)[0];
    if (mapa) return { interval: mapa.equidistance, zdroj: 'mapa' };
    const orisInterval = await zOrisu(embargo);
    if (orisInterval) return { interval: orisInterval, zdroj: 'oris' };
    starsi ??= await nactiStarsi();
    const stejnyProstor = starsi.find((m) => Math.max(podilUvnitr(m.obrys, embargo.obrys), podilUvnitr(embargo.obrys, m.obrys)) >= MIN_PREKRYV);
    if (stejnyProstor) return { interval: stejnyProstor.equidistance, zdroj: 'starsi' };
    return { interval: POVOLENE[0], zdroj: 'vychozi' };
  };
}
