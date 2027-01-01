'use strict';

const PORTAL = 'https://mapy.ceskyorientak.cz';
const ORIS = 'https://oris.ceskyorientak.cz';
const SPORT_ORIS = { foot: 1, sprint: 1, ski: 2, mtbo: 3, trail: 4 };
const JINY_TERMIN = 14; // o kolik dní se smí lišit závod v ORISu, který nemá přesně datum embarga
const SPORTY = { foot: 'OB', sprint: 'Sprint', mtbo: 'MTBO', ski: 'LOB', trail: 'Trail', extreme: 'Extrémní', indoor: 'Indoor', other: 'Jiný' };
const CR = [[12.0, 48.5], [18.95, 51.1]];
const DAVKA = 200; // kolik řádků seznamu se vykreslí najednou
const MAX_V_POPUPU = 40;
const ZOOM_OBRYSU = 10; // od tohoto přiblížení stačí obrysy, body a shluky zmizí
const BARVY = { aktualni: '#c62828', mapa: '#7a1fa2', doma: '#00796b', stare: '#5b665f' };
const CESKO = [12.0, 48.5, 18.95, 51.1]; // západ, jih, východ, sever; za hranicemi podklady ČÚZK nejsou
const OKRAJ = 0.05; // mapa s menším překryvem zasahuje do embarga jen okrajem

// Osobní archivy DOMA, stejný seznam je v aktualizace.php.
const SOUBORY_DOMA = ['doma-martijan', 'doma-hnizdil', 'doma-fyzio', 'doma-omap'];

// Soubory archivu: [název, od roku, do roku]. Stejné dělení je v aktualizace.php.
const SOUBORY_ARCHIVU = [
  ['2020', 2020, 9999], ['2015', 2015, 2019], ['2010', 2010, 2014], ['2000', 2000, 2009],
  ['1990', 1990, 1999], ['1980', 1980, 1989], ['1950', 0, 1979],
];

const $ = (id) => document.getElementById(id);
const dnes = new Date().toLocaleDateString('sv-SE'); // RRRR-MM-DD v místním čase
const collator = new Intl.Collator('cs', { numeric: true });
const porovnej = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(a, b));
const bezDiakritiky = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const datum = (iso) => (iso ? iso.split('-').reverse().map(Number).join('. ') : 'bez data');
const jeAktualni = (e) => e.do !== null && e.do >= dnes;
const plochaKm = (m) => (m.plocha ? `${m.plocha.toLocaleString('cs-CZ')} km²` : '');
const meritko = (m) => (m.meritko ? `1 : ${m.meritko.toLocaleString('cs-CZ')}` : '');
// Nula a nesmyslně vysoká čísla znamenají, že ekvidistance na portálu není.
const ekvidistance = (m) => (m.ekvidistance > 0 && m.ekvidistance <= 50 ? `${m.ekvidistance.toLocaleString('cs-CZ')} m` : '');
const odkazPortal = (z) => `${PORTAL}/cs/maps/${z.id}/fusion`;
const odkazNahled = (m) => (m.nahled ? `${PORTAL}/data/jpg/${encodeURIComponent(m.nahled)}.jpg` : '');
const obrazekDoma = (z, pripona) => {
  const m = z.odkaz.match(/^(.*?)show_map\.php\?.*?\bmap=(\d+).*$/);
  return m ? `${m[1]}map_images/${m[2]}${pripona}` : '';
};
/** Adresy obrázku mapy v pořadí, v jakém se mají zkusit. */
const obrazkyMapy = (z) => (z.odkaz ? [obrazekDoma(z, '.blank.jpg'), obrazekDoma(z, '.jpg')] : [odkazNahled(z)]).filter(Boolean);
const sklonuj = (n, jeden, dva, pet) => `${n.toLocaleString('cs-CZ')} ${n === 1 ? jeden : n >= 2 && n <= 4 ? dva : pet}`;

function prvek(znacka, text, vlastnosti = {}) {
  const el = document.createElement(znacka);
  if (text !== undefined) el.textContent = text;
  return Object.assign(el, vlastnosti);
}
const odkaz = (text, href) => prvek('a', text, { href, target: '_blank', rel: 'noopener' });

/**
 * Odkaz na obrázek mapy. Běžné kliknutí otevře prohlížeč map, s Ctrl nebo prostředním tlačítkem nová karta.
 * U hotové mapy z omapa.cz se místo obrázku z archivu ukáže její náhled.
 */
function odkazObrazek(text, z, hotova) {
  const [adresa] = hotova ? [hotova.obrazek] : obrazkyMapy(z);
  if (!adresa) return '–';
  const a = odkaz(text, adresa);
  a.addEventListener('click', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    otevriProhlizec(z, hotova);
  });
  return a;
}

/** Typ mapy. Lesní a sprintovou mapu pro OB rozliší mapový klíč, u starých map v parcích a u jiných klíčů zůstává jen OB. */
function typMapy(z) {
  if (z.sport === 'foot' && z.klic === 'isom' && z.meritko > 5000) return 'Lesní OB';
  if (z.sport === 'foot' && z.klic === 'issprom' && z.meritko <= 5000) return SPORTY.sprint;
  return SPORTY[z.sport] || z.sport || 'Neurčeno';
}

/* ---------- Co se liší mezi embargy a archivem ---------- */

const REZIMY = {
  embarga: {
    klic: 'embarga',
    vse: '', // hodnota období, ve které jsou všechny záznamy
    pocet: (n) => sklonuj(n, 'embargo', 'embarga', 'embarg'),
    hledat: 'Název závodu',
    razeni: { podle: 'do', smer: 1 },
    varovatPoDnech: 3,
    sport: null, // embarga jsou jen na pěší OB, údaj z portálu nic neříká
    typ: (z) => (jeAktualni(z) ? 'aktualni' : 'stare'),
    soubory: () => ['embarga'],
    odpovidaObdobi: (z, v) => v === '' || (v === 'aktualni' ? jeAktualni(z) : (z.do || '').startsWith(v)),
    sloupce: [
      { klic: 'do', nadpis: 'Embargo do', obsah: (z) => datum(z.do) },
      { klic: 'nazev', nadpis: 'Závod' },
      { klic: 'klub', nadpis: 'Klub' },
    ],
    popis: (z) => [`Embargo do: ${datum(z.do)}`],
    csv: {
      soubor: 'embarga.csv',
      hlavicka: ['Embargo do', 'Závod', 'Klub', 'Odkaz'],
      radek: (z) => [z.do, z.nazev, z.klub, odkazPortal(z)],
    },
    vypln: 0.25,
  },
  archiv: {
    klic: 'mapy',
    vse: '0-9999',
    pocet: (n) => sklonuj(n, 'mapa', 'mapy', 'map'),
    hledat: 'Název, místo, vydavatel',
    razeni: { podle: 'rok', smer: -1 },
    varovatPoDnech: 10,
    sport: typMapy,
    typ: () => 'mapa',
    soubory: (v) => {
      const [od, po] = v.split('-').map(Number);
      return SOUBORY_ARCHIVU.filter(([, a, b]) => a <= po && b >= od).map(([nazev]) => `archiv-${nazev}`);
    },
    odpovidaObdobi: (z, v) => {
      const [od, po] = v.split('-').map(Number);
      return z.rok >= od && z.rok <= po;
    },
    sloupce: [
      { klic: 'rok', nadpis: 'Rok' },
      { klic: 'nazev', nadpis: 'Mapa' },
      { klic: 'klub', nadpis: 'Klub' },
      { nadpis: 'Náhled', obsah: (z) => odkazObrazek('Náhled', z) },
    ],
    typMapy: (z) => [typMapy(z), meritko(z), ekvidistance(z) && `E ${ekvidistance(z)}`].filter(Boolean).join(', '),
    podNazvem: (z) => [z.misto, plochaKm(z)].filter(Boolean).join(', '),
    popis: (z) => [
      [`Rok: ${z.rok}`, meritko(z) && `měřítko ${meritko(z)}`, ekvidistance(z) && `ekvidistance ${ekvidistance(z)}`, plochaKm(z) && `plocha ${plochaKm(z)}`].filter(Boolean).join(', '),
      z.misto && `Místo: ${z.misto}`,
      z.vydavatel && `Vydavatel: ${z.vydavatel}`,
    ].filter(Boolean),
    csv: {
      soubor: 'archiv-map.csv',
      hlavicka: ['Rok', 'Mapa', 'Místo', 'Klub', 'Vydavatel', 'Sport', 'Měřítko', 'Ekvidistance (m)', 'Plocha (km²)', 'Číslo', 'Náhled', 'Odkaz'],
      radek: (z) => [z.rok, z.nazev, z.misto, z.klub, z.vydavatel, sport(z), z.meritko || '',
        ekvidistance(z) ? String(z.ekvidistance).replace('.', ',') : '',
        z.plocha ? String(z.plocha).replace('.', ',') : '', z.id, odkazNahled(z), odkazPortal(z)],
    },
    vypln: 0.07,
  },
};

REZIMY.doma = {
  klic: 'doma',
  vse: '',
  pocet: REZIMY.archiv.pocet,
  hledat: 'Název, místo nebo závodník',
  razeni: { podle: 'datum', smer: -1 },
  varovatPoDnech: 21,
  skupina: 'archiv',
  nadpisSkupiny: 'Archiv',
  sport: null,
  typ: () => 'doma',
  soubory: () => SOUBORY_DOMA,
  staciCast: true, // archivy patří různým lidem, výpadek jednoho nesmí schovat ostatní
  odpovidaObdobi: (z, v) => z.datum.startsWith(v),
  sloupce: [
    { klic: 'datum', nadpis: 'Datum', obsah: (z) => datum(z.datum) },
    { klic: 'nazev', nadpis: 'Mapa' },
    { klic: 'archiv', nadpis: 'Archiv', obsah: (z) => z.archiv.replace('-', '\u2011') },
    { nadpis: 'Náhled', obsah: (z) => odkazObrazek('Náhled', z) },
  ],
  popis: (z) => [`Datum: ${datum(z.datum)}`, z.misto && `Místo: ${z.misto}`, `Osobní archiv: ${z.archiv}${z.autor ? `, ${z.autor}` : ''}`].filter(Boolean),
  csv: {
    soubor: 'osobni-archivy.csv',
    hlavicka: ['Datum', 'Mapa', 'Místo', 'Archiv', 'Závodník', 'Odkaz'],
    radek: (z) => [z.datum, z.nazev, z.misto, z.archiv, z.autor || '', z.odkaz],
  },
  vypln: 0.05,
};

let jmenoRezimu = null;
let rezim = null;
let razeni = null;
let zaznamy = [];
let zobrazena = [];
let vykresleno = 0;
let vybrane = null;
let detail = null; // otevřené embargo: { embargo, uvnitr, okrajem, doma, vybranaMapa }
let mapa = null;
let mapaHotova = false;
let popup = null;
let poradiNacitani = 0;
let cil = null; // záznam z odkazu, který se má po načtení dat otevřít: { id, rok }
let cekaNaMapu = null; // záznam vybraný dřív, než byla mapa připravená

// Embarga a mapy se v detailu embarga míchají, druh záznamu se proto pozná podle něj samotného.
const druh = (z) => ('rok' in z ? REZIMY.archiv : 'archiv' in z ? REZIMY.doma : REZIMY.embarga);
const skupina = (z) => z[rezim.skupina || 'klub'];
const sport = (z) => (druh(z).sport ? druh(z).sport(z) : '');
const klubASport = (z) => [z.klub && `Klub: ${z.klub}`, sport(z) && `Sport: ${sport(z)}`].filter(Boolean).join(', ');

/* ---------- Data ---------- */

const stazene = new Map();

function doplnGeometrii(z) {
  // Některé obrysy mají na portálu délku posunutou o celou otočku (-342° místo 18°).
  const otocky = z.obrys.length ? Math.round(z.obrys[0][0] / 360) * 360 : 0;
  if (otocky) z.obrys = z.obrys.map(([x, y]) => [Math.round((x - otocky) * 1e5) / 1e5, y]);
  let [z1, j1, v1, s1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of z.obrys) {
    if (x < z1) z1 = x;
    if (x > v1) v1 = x;
    if (y < j1) j1 = y;
    if (y > s1) s1 = y;
  }
  z.meze = z.obrys.length ? [[z1, j1], [v1, s1]] : null;
  z.hledani = bezDiakritiky(`${z.nazev} ${z.misto || ''} ${z.vydavatel || ''} ${z.autor || ''}`);
}

function stahni(soubor, klic) {
  if (!stazene.has(soubor)) {
    const slib = fetch(`data/${soubor}.json`, { cache: 'no-cache' }).then(async (r) => {
      if (!r.ok) throw new Error(`${soubor}: HTTP ${r.status}`);
      const data = await r.json();
      if (klic !== 'zavody') data[klic].forEach(doplnGeometrii);
      return { kdy: new Date(data.aktualizovano), zaznamy: data[klic] };
    });
    slib.catch(() => stazene.delete(soubor)); // příště to zkusit znovu
    stazene.set(soubor, slib);
  }
  return stazene.get(soubor);
}

/* ---------- Překryv obrysů ---------- */

function bodUvnitr([x, y], obrys) {
  let uvnitr = false;
  for (let i = 0, j = obrys.length - 1; i < obrys.length; j = i++) {
    const [x1, y1] = obrys[i];
    const [x2, y2] = obrys[j];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) uvnitr = !uvnitr;
  }
  return uvnitr;
}

function useckySeKrizi(a, b, c, d) {
  const strana = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return strana(a, b, c) * strana(a, b, d) < 0 && strana(c, d, a) * strana(c, d, b) < 0;
}

function prekryvajiSe(a, b) {
  if (!a.meze || !b.meze) return false;
  const [[az, aj], [av, as]] = a.meze;
  const [[bz, bj], [bv, bs]] = b.meze;
  if (az > bv || bz > av || aj > bs || bj > as) return false;
  if (bodUvnitr(a.obrys[0], b.obrys) || bodUvnitr(b.obrys[0], a.obrys)) return true;
  for (let i = 1; i < a.obrys.length; i++) {
    for (let j = 1; j < b.obrys.length; j++) {
      if (useckySeKrizi(a.obrys[i - 1], a.obrys[i], b.obrys[j - 1], b.obrys[j])) return true;
    }
  }
  return false;
}

function plocha(obrys) {
  let s = 0;
  for (let i = 1; i < obrys.length; i++) {
    // Souřadnice vztažené k prvnímu bodu, jinak by se u malých ploch ztratila přesnost.
    const [x0, y0] = obrys[0];
    s += (obrys[i - 1][0] - x0) * (obrys[i][1] - y0) - (obrys[i][0] - x0) * (obrys[i - 1][1] - y0);
  }
  return Math.abs(s) / 2;
}

/** Společná plocha jako podíl menšího z obou obrysů, odhadnutá mřížkou bodů. */
function podilPrekryvu(a, b) {
  const N = 40;
  const [z, j] = [0, 1].map((i) => Math.max(a.meze[0][i], b.meze[0][i]));
  const [v, s] = [0, 1].map((i) => Math.min(a.meze[1][i], b.meze[1][i]));
  let uvnitr = 0;
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      const bod = [z + ((v - z) * (i + 0.5)) / N, j + ((s - j) * (k + 0.5)) / N];
      if (bodUvnitr(bod, a.obrys) && bodUvnitr(bod, b.obrys)) uvnitr++;
    }
  }
  const mensi = Math.min(plocha(a.obrys), plocha(b.obrys));
  return mensi ? ((uvnitr / (N * N)) * (v - z) * (s - j)) / mensi : 0;
}

/** Stáhne osobní archivy, které jsou zrovna dostupné. Chybu ohlásí, jen když není žádný. */
async function stahniDostupne(soubory, klic) {
  const vysledky = await Promise.allSettled(soubory.map((s) => stahni(s, klic)));
  const casti = vysledky.filter((v) => v.status === 'fulfilled').map((v) => v.value);
  vysledky.filter((v) => v.status === 'rejected').forEach((v) => console.warn(v.reason));
  if (!casti.length) throw vysledky[0].reason;
  return casti;
}

/** Mapy z osobních archivů v prostoru embarga, null při chybě. */
async function domaVProstoru(embargo) {
  try {
    const casti = await stahniDostupne(SOUBORY_DOMA, REZIMY.doma.klic);
    return casti.flatMap((c) => c.zaznamy.filter((m) => prekryvajiSe(embargo, m) && podilPrekryvu(embargo, m) >= OKRAJ))
      .sort((a, b) => b.datum.localeCompare(a.datum));
  } catch (chyba) {
    console.error(chyba);
    return null;
  }
}

/** Mapy z archivu, které se s embargem překrývají: { uvnitr, okrajem }. */
async function mapyVProstoru(embargo) {
  const casti = await Promise.all(SOUBORY_ARCHIVU.map(([nazev]) => stahni(`archiv-${nazev}`, REZIMY.archiv.klic)));
  const mapy = casti.flatMap((c) => c.zaznamy.filter((m) => prekryvajiSe(embargo, m)))
    .sort((a, b) => b.rok - a.rok || porovnej(a.nazev, b.nazev));
  const uvnitr = mapy.filter((m) => podilPrekryvu(embargo, m) >= OKRAJ);
  return { uvnitr, okrajem: mapy.filter((m) => !uvnitr.includes(m)) };
}

/* ---------- Závody z ORISu ---------- */

const slova = (s) => bezDiakritiky(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Jaká část slov z názvu embarga je i v názvu závodu. */
function shodaNazvu(embargo, zavod) {
  const hledana = slova(embargo.nazev);
  const nalezena = new Set(slova(zavod.nazev));
  return hledana.length ? hledana.filter((s) => nalezena.has(s)).length / hledana.length : 0;
}

/** Závody ke zvolenému embargu: { zavody, presne }. ORIS a portál nemají společné číslo závodu. */
async function najdiZavody(embargo) {
  if (!embargo.do || !embargo.klub) return { zavody: [], presne: true };
  const { zaznamy: rok } = await stahni(`zavody-${embargo.do.slice(0, 4)}`, 'zavody');
  const kandidati = rok.filter((z) => z.kluby.includes(embargo.klub) &&
    (!SPORT_ORIS[embargo.sport] || z.sport === SPORT_ORIS[embargo.sport]));
  const nejlepsi = (seznam) => {
    const max = Math.max(...seznam.map((z) => shodaNazvu(embargo, z)));
    return seznam.filter((z) => shodaNazvu(embargo, z) === max);
  };

  const presne = kandidati.filter((z) => z.datum === embargo.do);
  if (presne.length) return { zavody: nejlepsi(presne), presne: true };

  const odstup = (z) => Math.abs(new Date(z.datum) - new Date(embargo.do)) / 864e5;
  const blizke = kandidati.filter((z) => odstup(z) <= JINY_TERMIN && shodaNazvu(embargo, z) >= 0.5);
  return { zavody: blizke.length ? nejlepsi(blizke) : [], presne: false };
}

async function vypisZavody(tento) {
  const cil = $('d-zavod');
  cil.textContent = 'Hledám závod v ORISu…';
  let text;
  let zavody = [];
  try {
    const nalez = await najdiZavody(tento.embargo);
    zavody = nalez.zavody;
    if (!zavody.length) text = 'V ORISu se odpovídající závod nenašel.';
    else if (nalez.presne) text = zavody.length > 1 ? 'Závody v ORISu:' : 'Závod v ORISu:';
    else text = zavody.length > 1 ? 'V ORISu jsou podobné závody v jiném termínu:' : 'V ORISu je podobný závod v jiném termínu:';
  } catch (chyba) {
    console.error(chyba);
    text = 'Závody z ORISu se nepodařilo načíst.';
  }
  if (detail !== tento) return; // mezitím uživatel otevřel jiné embargo
  cil.replaceChildren(prvek('div', text), ...zavody.map((z) => {
    const p = prvek('div');
    p.append(odkaz(z.nazev, `${ORIS}/Zavod?id=${z.id}`), ` (${datum(z.datum)}${z.zruseno ? ', zrušeno' : ''})`);
    return p;
  }));
}

/** Načte soubory potřebné pro zvolené období a překreslí stránku. */
async function nacti() {
  const poradi = ++poradiNacitani;
  const aktualniRezim = rezim;
  $('pocet').textContent = 'Načítám…';
  let casti;
  try {
    if (jmenoRezimu === 'embarga') hotove = await hotoveMapy().catch((chyba) => { console.error(chyba); return {}; });
    const soubory = rezim.soubory($('f-rok').value);
    casti = rezim.staciCast
      ? await stahniDostupne(soubory, aktualniRezim.klic)
      : await Promise.all(soubory.map((s) => stahni(s, aktualniRezim.klic)));
  } catch (chyba) {
    console.error(chyba);
    if (poradi !== poradiNacitani) return;
    zaznamy = [];
    filtruj();
    $('prazdno').hidden = true;
    $('stari').textContent = '';
    $('pocet').textContent = 'Data se nepodařilo načíst. Zkuste stránku obnovit.';
    return;
  }
  if (poradi !== poradiNacitani) return; // mezitím uživatel zvolil něco jiného

  zaznamy = casti.flatMap((c) => c.zaznamy);
  const kdy = new Date(Math.min(...casti.map((c) => c.kdy)));
  $('stari').textContent = `Aktualizováno ${kdy.toLocaleString('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' })}.`;
  if (Date.now() - kdy > rezim.varovatPoDnech * 864e5) {
    $('stari').textContent += ` Pozor, data jsou starší než ${rezim.varovatPoDnech} ${rezim.varovatPoDnech < 5 ? 'dny' : 'dní'}.`;
  }
  naplnKlubyASporty();
  filtruj();
  otevriCil();
}

/* ---------- Filtry ---------- */

const moznost = (hodnota, text) => new Option(text, hodnota);

async function naplnObdobi() {
  if (jmenoRezimu === 'embarga') {
    $('f-rok').replaceChildren(moznost('aktualni', 'Aktuální'), moznost('', 'Všechny roky'));
    const { zaznamy: vsechna } = await stahni('embarga', 'embarga');
    if (jmenoRezimu !== 'embarga') return;
    const roky = [...new Set(vsechna.map((e) => e.do && e.do.slice(0, 4)).filter(Boolean))].sort().reverse();
    $('f-rok').options[0].after(...roky.map((r) => moznost(r, r)));
    return;
  }
  if (jmenoRezimu === 'doma') {
    $('f-rok').replaceChildren(moznost('', 'Všechny roky'));
    const casti = await stahniDostupne(SOUBORY_DOMA, REZIMY.doma.klic);
    if (jmenoRezimu !== 'doma') return;
    const roky = [...new Set(casti.flatMap((c) => c.zaznamy.map((z) => z.datum.slice(0, 4))))].sort().reverse();
    $('f-rok').append(...roky.map((r) => moznost(r, r)));
    return;
  }
  const obdobi = prvek('optgroup', undefined, { label: 'Období' });
  obdobi.append(
    moznost('2020-9999', 'Od roku 2020'), moznost('2010-2019', '2010–2019'), moznost('2000-2009', '2000–2009'),
    moznost('1990-1999', '1990–1999'), moznost('1980-1989', '1980–1989'), moznost('0-1979', 'Do roku 1979'),
    moznost('0-9999', 'Všechny mapy'),
  );
  const roky = prvek('optgroup', undefined, { label: 'Jeden rok' });
  for (let r = Number(dnes.slice(0, 4)) + 1; r >= 1960; r--) roky.append(moznost(`${r}-${r}`, r));
  $('f-rok').replaceChildren(obdobi, roky);
}

function naplnVyber(id, hodnoty) {
  const drive = $(id).value;
  const seznam = [...new Set(hodnoty.filter(Boolean))].sort(porovnej);
  $(id).replaceChildren(moznost('', 'Všechny'), ...seznam.map((h) => moznost(h, h)));
  $(id).value = seznam.includes(drive) ? drive : '';
}

/** Nabídne jen kluby a sporty, které ve zvoleném období opravdu jsou. */
function naplnKlubyASporty() {
  const obdobi = $('f-rok').value;
  const vObdobi = zaznamy.filter((z) => rezim.odpovidaObdobi(z, obdobi));
  naplnVyber('f-klub', vObdobi.map(skupina));
  naplnVyber('f-sport', vObdobi.map(sport));
}

function filtruj() {
  const obdobi = $('f-rok').value;
  const klub = $('f-klub').value;
  const sp = $('f-sport').value;
  const text = bezDiakritiky($('f-text').value.trim());

  zavriDetail();
  zobrazena = zaznamy.filter((z) =>
    rezim.odpovidaObdobi(z, obdobi) &&
    (!klub || skupina(z) === klub) &&
    (!sp || sport(z) === sp) &&
    (!text || z.hledani.includes(text) || String(z.id) === text)); // číslo mapy jen celé

  serad();
  if (vybrane !== null && !zobrazena.some((z) => z.id === vybrane)) zrusVyber();
  vykresliSeznam();
  vykresliMapu();
}

/* ---------- Seznam ---------- */

function serad() {
  const { podle, smer } = razeni;
  zobrazena.sort((a, b) => {
    // Prázdné hodnoty patří na konec bez ohledu na směr řazení.
    if (!a[podle] || !b[podle]) return (a[podle] ? 0 : 1) - (b[podle] ? 0 : 1);
    return smer * porovnej(a[podle], b[podle]) || porovnej(a.do || a.nazev, b.do || b.nazev);
  });
}

function vykresliHlavicku() {
  $('hlavicka').replaceChildren(...rezim.sloupce.map((s) => {
    const th = prvek('th');
    if (!s.klic) {
      th.append(prvek('span', s.nadpis));
      return th;
    }
    const b = prvek('button', s.nadpis, { type: 'button' });
    b.addEventListener('click', () => {
      razeni = { podle: s.klic, smer: razeni.podle === s.klic ? -razeni.smer : 1 };
      vykresliHlavicku();
      serad();
      vykresliSeznam();
    });
    if (razeni.podle === s.klic) th.setAttribute('aria-sort', razeni.smer === 1 ? 'ascending' : 'descending');
    th.append(b);
    return th;
  }));
}

function radek(z) {
  const tr = prvek('tr');
  tr.dataset.id = z.id;
  tr.classList.toggle('stary', druh(z).typ(z) === 'stare');
  tr.classList.toggle('vybrany', z.id === vybrane);
  druh(z).sloupce.forEach((s) => {
    const td = prvek('td');
    if (s.klic === 'nazev') {
      td.append(prvek('button', z.nazev, { type: 'button' }));
      if (!z.obrys.length) td.append(' (na portálu chybí obrys)');
      const typ = druh(z).typMapy?.(z);
      if (typ) td.append(prvek('div', typ, { className: 'typ-mapy' }));
      const pod = druh(z).podNazvem?.(z);
      if (pod) td.append(prvek('div', pod, { className: 'pod-nazvem' }));
      if (druh(z) === REZIMY.embarga && hotove[z.id]) td.append(prvek('div', 'Hotová mapa', { className: 'pod-nazvem ma-mapu' }));
    } else {
      td.append(s.obsah ? s.obsah(z) : z[s.klic] || '–');
    }
    tr.append(td);
  });
  return tr;
}

function pridejRadky(do_) {
  $('seznam').append(...zobrazena.slice(vykresleno, do_).map(radek));
  vykresleno = Math.min(do_, zobrazena.length);
}

function vykresliSeznam() {
  const n = zobrazena.length;
  $('pocet').textContent = rezim.pocet(n);
  $('prazdno').hidden = n > 0;
  $('csv').disabled = n === 0;
  $('seznam').replaceChildren();
  document.querySelector('.tabulka').scrollTop = 0;
  vykresleno = 0;
  pridejRadky(DAVKA);
}

function oznacRadek(posunout) {
  if (posunout) {
    const poradi = zobrazena.findIndex((z) => z.id === vybrane);
    if (poradi >= vykresleno) pridejRadky(poradi + DAVKA);
  }
  document.querySelectorAll('#seznam .vybrany').forEach((r) => r.classList.remove('vybrany'));
  const r = document.querySelector(`#seznam tr[data-id="${vybrane}"]`);
  if (!r) return;
  r.classList.add('vybrany');
  if (posunout) r.scrollIntoView({ block: 'center' });
}

function zrusVyber() {
  zavriDetail();
  vybrane = null;
  zapisAdresu(null);
  if (popup) popup.remove();
}

/* ---------- Detail embarga s mapami z archivu ---------- */

function zavriDetail() {
  if (!detail) return;
  detail = null;
  zapisAdresu(null);
  $('detail').hidden = true;
  $('prehled').hidden = false;
  if (popup) popup.remove();
  vykresliPrekryv();
  oznacRadek(true);
}

async function otevriDetail(embargo) {
  if (detail && detail.embargo === embargo) return;
  const tento = { embargo, uvnitr: [], okrajem: [], doma: [], vybranaMapa: null };
  detail = tento;
  $('prehled').hidden = true;
  $('detail').hidden = false;
  $('detail').scrollTop = 0;
  $('d-nazev').textContent = embargo.nazev;
  const odkazy = prvek('div', undefined, { className: 'popup-odkazy' });
  odkazy.append(odkaz('Záznam na portálu ČSOS', odkazPortal(embargo)), tlacitkoSdilet(embargo));
  $('d-popis').replaceChildren(
    prvek('div', `Embargo do: ${datum(embargo.do)}`),
    prvek('div', klubASport(embargo)),
    odkazy,
    stazeniObrysu(embargo),
    naOmapu(embargo),
  );
  vypisZavody(tento);
  vypisHotovouMapu(tento);
  $('d-seznam').replaceChildren();
  $('d-tabulka').hidden = true;
  vykresliPrekryv();
  if (!embargo.meze) {
    $('d-pocet').textContent = 'Embargo nemá na portálu obrys, mapy k němu proto nejde najít.';
    return;
  }
  $('d-pocet').textContent = 'Hledám mapy v archivu…';
  try {
    const [zPortalu, doma] = await Promise.all([mapyVProstoru(embargo), domaVProstoru(embargo)]);
    Object.assign(tento, zPortalu, { doma: doma || [], domaChybi: !doma });
  } catch (chyba) {
    console.error(chyba);
    if (detail === tento) $('d-pocet').textContent = 'Archiv map se nepodařilo načíst. Zkuste embargo otevřít znovu.';
    return;
  }
  if (detail !== tento) return; // mezitím uživatel otevřel jiné embargo
  const n = tento.uvnitr.length;
  $('d-pocet').textContent = n ? `V tomto prostoru: ${REZIMY.archiv.pocet(n)}` : 'V tomto prostoru archiv žádnou mapu nemá.';
  $('d-tabulka').hidden = n + tento.okrajem.length + tento.doma.length === 0 && !tento.domaChybi;
  $('d-seznam').replaceChildren(...tento.uvnitr.map(radek));
  const pridejSkupinu = (text, mapy) => {
    const nadpis = prvek('tr', undefined, { className: 'skupina' });
    nadpis.append(prvek('th', text, { colSpan: 4 }));
    $('d-seznam').append(nadpis, ...mapy.map(radek));
  };
  if (tento.okrajem.length) pridejSkupinu(`Zasahují jen okrajem: ${REZIMY.archiv.pocet(tento.okrajem.length)}`, tento.okrajem);
  if (tento.doma.length) pridejSkupinu(`Z osobních archivů: ${REZIMY.doma.pocet(tento.doma.length)}`, tento.doma);
  if (tento.domaChybi) pridejSkupinu('Osobní archivy se nepodařilo načíst.', []);
  vykresliPrekryv();
}

function vyberMapuVDetailu(id) {
  const m = [...detail.uvnitr, ...detail.okrajem, ...detail.doma].find((x) => x.id === id);
  detail.vybranaMapa = id;
  [...$('d-seznam').children].forEach((r) => r.classList.toggle('vybrany', Number(r.dataset.id) === id));
  if (!mapaHotova) return;
  prepni(true);
  vykresliPrekryv();
  ukazObrys(m);
}

/* ---------- Mapa ---------- */

function geojson(seznam, typ) {
  return {
    type: 'FeatureCollection',
    features: seznam.filter((z) => z.meze).map((z) => ({
      type: 'Feature',
      properties: { id: z.id, typ: druh(z).typ(z) },
      geometry: typ === 'bod'
        ? { type: 'Point', coordinates: [(z.meze[0][0] + z.meze[1][0]) / 2, (z.meze[0][1] + z.meze[1][1]) / 2] }
        : { type: 'Polygon', coordinates: [z.obrys] },
    })),
  };
}

function vykresliMapu() {
  if (!mapaHotova) return;
  mapa.setPaintProperty('vypln', 'fill-opacity', rezim.vypln);
  mapa.getSource('plochy').setData(geojson(zobrazena, 'plocha'));
  mapa.getSource('body').setData(geojson(zobrazena, 'bod'));
  zvyrazni();
}

/** Obrysy archivních map pod otevřeným embargem. */
function vykresliPrekryv() {
  if (!mapaHotova) return;
  // Mapy z osobních archivů a ty zasahující jen okrajem se kreslí, až když si je uživatel vybere v seznamu.
  const vybrana = detail ? [...detail.okrajem, ...detail.doma].filter((m) => m.id === detail.vybranaMapa) : [];
  mapa.getSource('prekryv').setData(geojson(detail ? [...detail.uvnitr, ...vybrana] : [], 'plocha'));
  zvyrazni();
}

function zvyrazni() {
  if (!mapaHotova) return;
  mapa.setFilter('vyber', ['==', ['get', 'id'], vybrane ?? -1]);
  mapa.setFilter('prekryv-vyber', ['==', ['get', 'id'], detail?.vybranaMapa ?? -1]);
}

function obsahPopupu(seznam) {
  const obal = prvek('div');
  if (seznam.length > 1) {
    const pocty = Object.values(REZIMY).map((r) => [r, seznam.filter((z) => druh(z) === r).length])
      .filter(([, n]) => n).map(([r, n]) => r.pocet(n));
    obal.append(prvek('div', `Na tomto místě: ${pocty.join(', ')}`, { className: 'popup-pocet' }));
  }
  seznam.slice(0, MAX_V_POPUPU).forEach((z) => {
    const p = prvek('div', undefined, { className: 'popup-polozka' });
    p.append(prvek('strong', z.nazev));
    druh(z).popis(z).forEach((t) => p.append(prvek('div', t)));
    p.append(prvek('div', klubASport(z)));
    const odkazy = prvek('div', undefined, { className: 'popup-odkazy' });
    if (obrazkyMapy(z).length) odkazy.append(odkazObrazek('Náhled mapy', z));
    odkazy.append(z.odkaz ? odkaz('Otevřít v osobním archivu', z.odkaz) : odkaz('Záznam na portálu ČSOS', odkazPortal(z)));
    odkazy.append(tlacitkoSdilet(z));
    p.append(odkazy, stazeniObrysu(z), naOmapu(z));
    if (detail && z === detail.embargo) {
      // Na mobilu mapa zakrývá seznam, tlačítko k němu vrátí. Na počítači ho skrývá styl.
      const b = prvek('button', 'Mapy v tomto prostoru', { type: 'button', className: 'jen-mobil' });
      b.addEventListener('click', () => prepni(false));
      p.append(b);
    }
    obal.append(p);
  });
  if (seznam.length > MAX_V_POPUPU) {
    obal.append(prvek('div', `A další: ${seznam.length - MAX_V_POPUPU}. Zúžíte je filtrem.`, { className: 'popup-polozka' }));
  }
  return obal;
}

function ukazPopup(poloha, seznam) {
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ maxWidth: '300px' })
    .setLngLat(poloha).setDOMContent(obsahPopupu(seznam)).addTo(mapa);
}

/** Přiblíží mapu na obrys záznamu a nad něj umístí okénko. */
function ukazObrys(z, doOkenka = [z]) {
  const [[z1, j1], [v1, s1]] = z.meze;
  const podklad = $('f-podklad');
  const mimoCesko = v1 < CESKO[0] || s1 < CESKO[1] || z1 > CESKO[2] || j1 > CESKO[3];
  if (mimoCesko && ['ztm', 'orto'].includes(podklad.value)) {
    podklad.value = 'osm';
    podklad.dispatchEvent(new Event('change'));
  }
  mapa.fitBounds(z.meze, { padding: 70, maxZoom: 14, duration: 700 });
  ukazPopup([(z.meze[0][0] + z.meze[1][0]) / 2, z.meze[1][1]], doOkenka);
}

/** Přiblíží mapu tak, aby se shluk rozpadl a všechny jeho záznamy byly vidět. */
async function rozbalShluk(shluk) {
  const zdroj = mapa.getSource('body');
  const { cluster_id: cislo, point_count: pocet } = shluk.properties;
  const [listy, zoom] = await Promise.all([zdroj.getClusterLeaves(cislo, pocet, 0), zdroj.getClusterExpansionZoom(cislo)]);
  const ids = new Set(listy.map((f) => f.properties.id));
  const meze = new maplibregl.LngLatBounds();
  zobrazena.filter((z) => ids.has(z.id)).forEach((z) => meze.extend(z.meze));
  if (meze.isEmpty()) return;
  const pohled = mapa.cameraForBounds(meze, { padding: 70, maxZoom: 14 });
  mapa.easeTo({ center: pohled.center, zoom: Math.max(pohled.zoom, zoom), duration: 700 });
}

/** Kolečko s počtem. Kreslí se tady, aby mapa kvůli číslicím nemusela stahovat cizí písmo. */
function obrazekShluku(id) {
  const [, typ, pocet] = id.split('-');
  const pomer = 2;
  const prumer = (pocet.length > 3 ? 54 : pocet.length > 2 ? 44 : pocet.length > 1 ? 36 : 30) * pomer;
  const platno = prvek('canvas', undefined, { width: prumer, height: prumer });
  const c = platno.getContext('2d');
  c.beginPath();
  c.arc(prumer / 2, prumer / 2, prumer / 2 - pomer, 0, 2 * Math.PI);
  c.fillStyle = BARVY[typ];
  c.fill();
  c.lineWidth = 2 * pomer;
  c.strokeStyle = '#fff';
  c.stroke();
  c.fillStyle = '#fff';
  c.font = `600 ${14 * pomer}px system-ui, "Segoe UI", sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(pocet, prumer / 2, prumer / 2 + pomer / 2);
  mapa.addImage(id, c.getImageData(0, 0, prumer, prumer), { pixelRatio: pomer });
}

function vyberZeSeznamu(id) {
  const z = zobrazena.find((x) => x.id === id);
  vybrane = id;
  cil = null;
  zapisAdresu(z);
  oznacRadek(false);
  zvyrazni();
  if (popup) popup.remove();
  if (jmenoRezimu === 'embarga') otevriDetail(z);
  cekaNaMapu = mapaHotova ? null : z;
  if (!mapaHotova || !z.meze) return;
  prepni(true);
  ukazObrys(z);
}

function prepni(naMapu) {
  document.body.classList.toggle('mapa', naMapu);
  $('prepinac').textContent = naMapu ? 'Zobrazit seznam' : 'Zobrazit mapu';
  if (mapa) mapa.resize();
}

/** Podklad Mapy.com je k dispozici, jen když je v nastaveni.js klíč. */
function podkladMapyCom() {
  const klic = window.MAPY_COM_KLIC;
  if (!klic) return null;
  $('f-podklad').append(moznost('mapycom', 'Turistická (Mapy.com)'));
  const dlazdice = window.devicePixelRatio > 1 ? '256@2x' : '256';
  return `https://api.mapy.com/v1/maptiles/outdoor/${dlazdice}/{z}/{x}/{y}?lang=cs&apikey=${encodeURIComponent(klic)}`;
}

/** Tlačítko s aktuální polohou. Poloha zůstává v prohlížeči, stránka ji nikam neposílá. */
function pridejPolohu() {
  const poloha = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true, timeout: 15000 },
    fitBoundsOptions: { maxZoom: 14 },
    trackUserLocation: true,
  });
  let casovac;
  poloha.on('error', (chyba) => {
    $('m-stav').textContent = chyba.code === 1
      ? 'Poloha je zakázaná. Povolte ji v nastavení prohlížeče a obnovte stránku.'
      : 'Polohu se nepodařilo zjistit.';
    clearTimeout(casovac);
    casovac = setTimeout(() => { $('m-stav').textContent = ''; }, 6000);
  });
  poloha.on('geolocate', () => { $('m-stav').textContent = ''; });
  mapa.addControl(poloha);
}

function pripravMapu() {
  const cuzk = (sluzba) => `https://ags.cuzk.gov.cz/arcgis1/rest/services/${sluzba}/MapServer/tile/{z}/{y}/{x}`;
  const zdrojCuzk = '© <a href="https://cuzk.gov.cz/">ČÚZK</a>';
  const rastr = (url, maxzoom, attribution, dalsi) => ({ type: 'raster', tiles: [url], tileSize: 256, maxzoom, attribution, ...dalsi });

  const zdroje = {
    ztm: rastr(cuzk('ZTM_WM'), 17, zdrojCuzk, { bounds: CESKO }),
    orto: rastr(cuzk('ORTOFOTO_WM'), 18, zdrojCuzk, { bounds: CESKO }),
    osm: rastr('https://tile.openstreetmap.org/{z}/{x}/{y}.png', 19, '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'),
  };
  const mapyCom = podkladMapyCom();
  if (mapyCom) zdroje.mapycom = rastr(mapyCom, 18, '<a href="https://api.mapy.com/copyright">© Seznam.cz a.s. a další</a>');
  const podklady = Object.keys(zdroje);
  const zvolPodklad = () => {
    const zvoleny = $('f-podklad').value;
    $('logo-mapy').hidden = zvoleny !== 'mapycom'; // podmínky Mapy.com vyžadují nad mapou viditelné logo
    // Než je styl připravený, změnit ho nejde. Volba se pak použije hned po jeho načtení.
    if (mapaHotova) podklady.forEach((id) => mapa.setLayoutProperty(id, 'visibility', id === zvoleny ? 'visible' : 'none'));
  };

  mapa = new maplibregl.Map({
    container: 'mapa',
    bounds: CR,
    dragRotate: false,
    pitchWithRotate: false,
    locale: {
      'NavigationControl.ZoomIn': 'Přiblížit',
      'NavigationControl.ZoomOut': 'Oddálit',
      'GeolocateControl.FindMyLocation': 'Moje poloha',
      'GeolocateControl.LocationNotAvailable': 'Poloha není dostupná',
    },
    style: {
      version: 8,
      sources: zdroje,
      layers: podklady.map((id) => ({
        id, type: 'raster', source: id, layout: { visibility: id === $('f-podklad').value ? 'visible' : 'none' },
      })),
    },
  });
  mapa.touchZoomRotate.disableRotation();
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  mapa.addControl(new maplibregl.ScaleControl());
  pridejPolohu();

  // Událost load by čekala i na dlaždice podkladu a pomalý podklad by zdržel embarga.
  mapa.once('style.load', () => {
    const barva = ['match', ['get', 'typ'], 'aktualni', BARVY.aktualni, 'mapa', BARVY.mapa, 'doma', BARVY.doma, BARVY.stare];
    const prazdne = { type: 'FeatureCollection', features: [] };
    mapa.addSource('plochy', { type: 'geojson', data: prazdne });
    mapa.addSource('prekryv', { type: 'geojson', data: prazdne });
    const kolik = (typ) => ['+', ['case', ['==', ['get', 'typ'], typ], 1, 0]];
    mapa.addSource('body', {
      type: 'geojson', data: prazdne,
      cluster: true, clusterRadius: 45, clusterMaxZoom: ZOOM_OBRYSU - 1,
      clusterProperties: { aktualni: kolik('aktualni'), mapa: kolik('mapa'), doma: kolik('doma') },
    });
    mapa.addLayer({ id: 'prekryv-vypln', type: 'fill', source: 'prekryv', paint: { 'fill-color': barva, 'fill-opacity': 0.04 } });
    mapa.addLayer({ id: 'prekryv-obrys', type: 'line', source: 'prekryv', paint: { 'line-color': barva, 'line-width': 1.2 } });
    mapa.addLayer({ id: 'vypln', type: 'fill', source: 'plochy', paint: { 'fill-color': barva } });
    mapa.addLayer({
      id: 'obrys', type: 'line', source: 'plochy',
      paint: { 'line-color': barva, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 12, 2] },
    });
    mapa.addLayer({ id: 'vyber', type: 'line', source: 'plochy', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': '#1b5fae', 'line-width': 4 } });
    mapa.addLayer({ id: 'prekryv-vyber', type: 'line', source: 'prekryv', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': barva, 'line-width': 4 } });
    // Při pohledu na celou republiku jsou plochy příliš malé, proto je doplní body.
    mapa.addLayer({
      id: 'tecky', type: 'circle', source: 'body', maxzoom: ZOOM_OBRYSU, filter: ['!', ['has', 'point_count']],
      paint: { 'circle-color': barva, 'circle-stroke-color': '#fff', 'circle-radius': 7, 'circle-stroke-width': 1.5 },
    });
    mapa.on('styleimagemissing', (ev) => { if (ev.id.startsWith('shluk-')) obrazekShluku(ev.id); });
    // Shluk embarg je červený, když je v něm aspoň jedno aktuální. Mapy mají barvu svého archivu.
    const barvaShluku = ['case', ...['aktualni', 'mapa', 'doma'].flatMap((typ) => [['>', ['get', typ], 0], typ]), 'stare'];
    mapa.addLayer({
      id: 'shluky', type: 'symbol', source: 'body', maxzoom: ZOOM_OBRYSU, filter: ['has', 'point_count'],
      layout: {
        'icon-image': ['concat', 'shluk-', barvaShluku, '-', ['to-string', ['get', 'point_count']]],
        'icon-allow-overlap': true,
      },
    });
    mapaHotova = true;
    zvolPodklad();
    vykresliMapu();
    vykresliPrekryv();
    if (cekaNaMapu?.meze && cekaNaMapu.id === vybrane) {
      prepni(true);
      ukazObrys(cekaNaMapu);
    }
  });

  const klikaci = ['vypln', 'tecky', 'prekryv-vypln'];
  mapa.on('click', (ev) => {
    if (!mapaHotova) return;
    const [shluk] = mapa.queryRenderedFeatures(ev.point, { layers: ['shluky'] });
    if (shluk) {
      rozbalShluk(shluk).catch(console.error); // shluk mohl mezitím zmizet změnou filtru
      return;
    }
    const ids = new Set(mapa.queryRenderedFeatures(ev.point, { layers: klikaci }).map((f) => f.properties.id));
    const nalezena = zobrazena.filter((z) => ids.has(z.id));
    if (nalezena.length && !(detail && nalezena.includes(detail.embargo))) {
      vybrane = nalezena[0].id;
      cil = null;
      zapisAdresu(nalezena[0]);
      zvyrazni();
      oznacRadek(true);
      if (jmenoRezimu === 'embarga') {
        otevriDetail(nalezena[0]);
        ukazObrys(nalezena[0], nalezena);
        return;
      }
    }
    const mapyZde = detail ? [...detail.uvnitr, ...detail.okrajem, ...detail.doma].filter((m) => ids.has(m.id)) : [];
    if (nalezena.length || mapyZde.length) ukazPopup(ev.lngLat, [...nalezena, ...mapyZde]);
  });
  [...klikaci, 'shluky'].forEach((v) => {
    mapa.on('mouseenter', v, () => { mapa.getCanvas().style.cursor = 'pointer'; });
    mapa.on('mouseleave', v, () => { mapa.getCanvas().style.cursor = ''; });
  });

  $('f-podklad').addEventListener('change', zvolPodklad);
}

/* ---------- Prohlížeč map ---------- */

// Obrázek leží v levém horním rohu plochy, pohled ho posouvá o x, y a zvětšuje měřítkem m.
const pohled = { x: 0, y: 0, m: 1, cely: 1 };
const prsty = new Map(); // právě stisknuté ukazatele
let obrazek = null;

function kresliPohled() {
  if (obrazek) obrazek.style.transform = `translate(${pohled.x}px, ${pohled.y}px) scale(${pohled.m})`;
}

/** Nedovolí mapu odtáhnout z plochy. Rozměr, který se do plochy vejde celý, vystředí. */
function srovnejPohled() {
  const { clientWidth: sirka, clientHeight: vyska } = $('p-plocha');
  const osa = (poloha, velikost, misto) => (velikost <= misto ? (misto - velikost) / 2 : Math.min(0, Math.max(misto - velikost, poloha)));
  pohled.x = osa(pohled.x, obrazek.naturalWidth * pohled.m, sirka);
  pohled.y = osa(pohled.y, obrazek.naturalHeight * pohled.m, vyska);
  kresliPohled();
}

function ukazCelou() {
  if (!obrazek) return;
  const { clientWidth: sirka, clientHeight: vyska } = $('p-plocha');
  pohled.cely = Math.min(sirka / obrazek.naturalWidth, vyska / obrazek.naturalHeight, 1);
  pohled.m = pohled.cely;
  srovnejPohled();
}

/** Změní zvětšení tak, aby místo na souřadnicích plochy zůstalo na svém místě. */
function zvetsi(nasobek, x = $('p-plocha').clientWidth / 2, y = $('p-plocha').clientHeight / 2) {
  if (!obrazek) return;
  const m = Math.min(Math.max(pohled.m * nasobek, pohled.cely), Math.max(4, pohled.cely * 4));
  pohled.x = x - (x - pohled.x) * (m / pohled.m);
  pohled.y = y - (y - pohled.y) * (m / pohled.m);
  pohled.m = m;
  srovnejPohled();
}

function otevriProhlizec(z, hotova) {
  const adresy = hotova ? [hotova.obrazek] : obrazkyMapy(z);
  $('p-nazev').textContent = z.nazev;
  $('p-popis').textContent = hotova ? hotova.popis : druh(z).popis(z).join(', ');
  if (hotova) $('p-zdroj').textContent = hotova.zdroje;
  else $('p-zdroj').replaceChildren(z.odkaz ? odkaz('Otevřít v osobním archivu', z.odkaz) : odkaz('Záznam na portálu ČSOS', odkazPortal(z)));
  obrazek = null;
  prsty.clear();
  $('prohlizec').showModal();

  const zkus = (poradi) => {
    const img = prvek('img', undefined, { alt: `Mapa ${z.nazev}`, draggable: false, referrerPolicy: 'no-referrer' });
    const plati = () => img.isConnected; // mezitím mohl uživatel okno zavřít nebo otevřít jinou mapu
    img.addEventListener('load', () => {
      if (!plati()) return;
      obrazek = img;
      img.style.visibility = '';
      $('p-stav').textContent = z.odkaz && poradi > 0 ? 'Verzi bez postupu tento archiv nemá.' : '';
      ukazCelou();
    });
    img.addEventListener('error', () => {
      if (!plati()) return;
      if (poradi + 1 < adresy.length) zkus(poradi + 1);
      else $('p-stav').textContent = 'Obrázek mapy se nepodařilo načíst.';
    });
    img.style.visibility = 'hidden';
    $('p-stav').textContent = 'Načítám mapu…';
    $('p-plocha').replaceChildren(img);
    img.src = adresy[poradi];
  };
  zkus(0);
}

function ovladaniProhlizece() {
  const plocha = $('p-plocha');
  const misto = (ev) => {
    const r = plocha.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const stred = () => {
    const [a, b = a] = [...prsty.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, rozestup: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  plocha.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const { x, y } = misto(ev);
    const posun = ev.deltaY * (ev.deltaMode === 1 ? 33 : 1); // Firefox posílá řádky místo bodů
    zvetsi(Math.exp(-Math.max(-300, Math.min(300, posun)) * 0.002), x, y);
  }, { passive: false });
  plocha.addEventListener('dblclick', (ev) => {
    const { x, y } = misto(ev);
    zvetsi(2, x, y);
  });
  plocha.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    plocha.setPointerCapture(ev.pointerId);
    prsty.set(ev.pointerId, misto(ev));
  });
  plocha.addEventListener('pointermove', (ev) => {
    if (!prsty.has(ev.pointerId)) return;
    const pred = stred();
    prsty.set(ev.pointerId, misto(ev));
    if (!obrazek) return;
    const po = stred();
    pohled.x += po.x - pred.x;
    pohled.y += po.y - pred.y;
    if (pred.rozestup && po.rozestup) zvetsi(po.rozestup / pred.rozestup, po.x, po.y);
    else srovnejPohled();
  });
  ['pointerup', 'pointercancel'].forEach((u) => plocha.addEventListener(u, (ev) => prsty.delete(ev.pointerId)));

  $('p-vic').addEventListener('click', () => zvetsi(1.5));
  $('p-min').addEventListener('click', () => zvetsi(1 / 1.5));
  $('p-cela').addEventListener('click', ukazCelou);
  $('prohlizec').addEventListener('keydown', (ev) => {
    if (ev.key === '+') zvetsi(1.5);
    else if (ev.key === '-') zvetsi(1 / 1.5);
    else if (ev.key === '0') ukazCelou();
  });
  $('prohlizec').addEventListener('close', () => {
    if ($('prohlizec').open) return; // událost chodí se zpožděním, okno už může ukazovat další mapu
    obrazek = null;
    plocha.replaceChildren(); // zastaví i nedokončené stahování
  });
  window.addEventListener('resize', () => {
    if (!obrazek) return;
    const { x, y, m, cely } = pohled;
    ukazCelou();
    if (m <= cely) return;
    // Zvětšená mapa zůstane, jak je. Na mobilu mění velikost okna i schování adresního řádku.
    Object.assign(pohled, { x, y, m: Math.max(m, pohled.cely) });
    srovnejPohled();
  });
}

/* ---------- CSV ---------- */

function textCsv() {
  const bunka = (h) => {
    let s = String(h ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // Excel by text jinak vyhodnotil jako vzorec
    return `"${s.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [rezim.csv.hlavicka, ...zobrazena.map(rezim.csv.radek)]
    .map((r) => r.map(bunka).join(';')).join('\r\n');
}

function ulozSoubor(nazev, typ, text) {
  const url = URL.createObjectURL(new Blob([text], { type: typ }));
  prvek('a', '', { href: url, download: nazev }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stahniCsv = () => ulozSoubor(rezim.csv.soubor, 'text/csv;charset=utf-8', textCsv());

/* ---------- Obrys jako GPX a GeoJSON ---------- */

const rokZaznamu = (z) => String(z.rok || z.do || z.datum || '').slice(0, 4);

function textGpx(z) {
  const xml = (s) => s.replace(/[\u0000-\u001f]/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = z.obrys.map(([x, y]) => `      <trkpt lat="${y}" lon="${x}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="omapy" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${xml(z.nazev)}</name>
    <desc>${xml(druh(z).popis(z).join(', '))}</desc>
    <trkseg>
${body}
    </trkseg>
  </trk>
</gpx>
`;
}

function textGeojson(z) {
  const { obrys, meze, hledani, ...vlastnosti } = z;
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: vlastnosti, geometry: { type: 'Polygon', coordinates: [obrys] } }],
  });
}

/** Řádek s tlačítky na stažení obrysu, u záznamu bez obrysu prázdný. */
function stazeniObrysu(z) {
  const obal = prvek('div', undefined, { className: 'popup-odkazy' });
  if (!z.meze) return obal;
  const nazev = [...slova(z.nazev), rokZaznamu(z)].filter(Boolean).join('-') || `obrys-${z.id}`;
  const tlacitko = (popis, pripona, typ, text) => {
    const b = prvek('button', popis, { type: 'button', className: 'jako-odkaz' });
    b.addEventListener('click', () => ulozSoubor(`obrys-${nazev}.${pripona}`, typ, text(z)));
    return b;
  };
  obal.append('Stáhnout obrys:', tlacitko('GPX', 'gpx', 'application/gpx+xml', textGpx), tlacitko('GeoJSON', 'geojson', 'application/geo+json', textGeojson));
  return obal;
}

/* ---------- Území na omapa.cz ---------- */

const OMAPA = 'https://omapa.cz';
const OMAPA_PRESAH = 215; // m na každou stranu, i s nepřesností přepočtu u velkých map zbude aspoň 200
const OMAPA_UHLOPRICNE = 0.75; // když natočený obdélník zabere méně než tolik, rohy se seříznou
const OMAPA_OKRAJ = 50; // m, tolik si omapa.cz sama přidá na každou stranu
const OMAPA_MAX_STRANA = 5000; // m i s okrajem
const OMAPA_MAX_SPRINT = 10; // km² obdélníku i s okrajem, platí pro Sprintovku a Map starter

// Zjednodušená státní hranice, zdroj ČÚZK (RÚIAN). Přesnost asi 400 m, stačí na rozlišení map v Česku a za hranicí.
const HRANICE_CESKA = [[14.292,51.046],[14.302,51.055],[14.316,51.056],[14.337,51.039],[14.362,51.045],[14.409,51.019],[14.454,51.036],[14.493,51.023],[14.491,51.044],[14.508,51.043],[14.499,51.022],[14.532,51.017],[14.54,51.01],[14.535,51.004],[14.565,51.01],[14.599,50.987],[14.596,50.963],[14.561,50.925],[14.564,50.919],[14.582,50.914],[14.65,50.932],[14.653,50.905],[14.637,50.898],[14.619,50.858],[14.69,50.838],[14.709,50.841],[14.722,50.822],[14.745,50.829],[14.766,50.819],[14.797,50.821],[14.83,50.873],[14.855,50.869],[14.874,50.877],[14.897,50.867],[14.902,50.876],[14.959,50.862],[15.002,50.869],[14.994,50.892],[15.007,50.907],[14.999,50.907],[14.989,50.922],[15.014,50.94],[15.011,50.963],[15.022,50.967],[15.006,50.987],[14.989,50.978],[14.968,50.99],[14.985,51.011],[14.997,51.009],[15.024,51.023],[15.035,51.013],[15.056,51.012],[15.061,51.023],[15.077,51.013],[15.107,51.01],[15.097,51.003],[15.105,50.991],[15.129,50.99],[15.142,50.991],[15.133,50.994],[15.144,51.013],[15.172,51.02],[15.171,50.987],[15.18,50.983],[15.192,50.981],[15.204,50.993],[15.237,50.999],[15.248,50.98],[15.274,50.98],[15.274,50.963],[15.292,50.953],[15.268,50.933],[15.277,50.891],[15.312,50.86],[15.354,50.851],[15.367,50.838],[15.376,50.821],[15.366,50.802],[15.375,50.778],[15.394,50.777],[15.421,50.803],[15.44,50.809],[15.481,50.791],[15.511,50.791],[15.524,50.777],[15.604,50.776],[15.622,50.765],[15.68,50.755],[15.689,50.743],[15.706,50.737],[15.779,50.742],[15.791,50.753],[15.816,50.755],[15.832,50.743],[15.83,50.724],[15.857,50.697],[15.861,50.674],[15.885,50.671],[15.961,50.692],[15.991,50.683],[16.005,50.657],[16.001,50.645],[16.022,50.63],[15.986,50.613],[16.025,50.599],[16.043,50.614],[16.056,50.61],[16.068,50.64],[16.104,50.663],[16.17,50.645],[16.184,50.627],[16.217,50.633],[16.235,50.672],[16.279,50.668],[16.284,50.66],[16.305,50.659],[16.322,50.667],[16.343,50.662],[16.351,50.648],[16.364,50.648],[16.394,50.619],[16.423,50.607],[16.445,50.58],[16.405,50.569],[16.411,50.548],[16.387,50.542],[16.402,50.53],[16.36,50.501],[16.344,50.496],[16.312,50.506],[16.312,50.494],[16.301,50.491],[16.294,50.479],[16.271,50.485],[16.275,50.477],[16.259,50.48],[16.249,50.474],[16.256,50.468],[16.243,50.463],[16.234,50.467],[16.235,50.46],[16.22,50.458],[16.232,50.443],[16.224,50.442],[16.213,50.452],[16.196,50.432],[16.21,50.427],[16.214,50.409],[16.238,50.414],[16.253,50.406],[16.247,50.396],[16.263,50.394],[16.279,50.367],[16.305,50.383],[16.361,50.38],[16.368,50.367],[16.362,50.35],[16.383,50.329],[16.399,50.319],[16.431,50.325],[16.49,50.264],[16.506,50.26],[16.517,50.243],[16.538,50.239],[16.557,50.22],[16.558,50.171],[16.585,50.152],[16.58,50.142],[16.611,50.133],[16.634,50.111],[16.689,50.098],[16.705,50.096],[16.72,50.103],[16.745,50.135],[16.782,50.144],[16.81,50.189],[16.823,50.189],[16.847,50.207],[16.875,50.198],[16.899,50.223],[16.956,50.223],[16.966,50.23],[16.963,50.239],[16.976,50.245],[16.999,50.216],[17.028,50.23],[17.002,50.256],[17.02,50.278],[17.003,50.302],[16.974,50.308],[16.968,50.316],[16.946,50.315],[16.934,50.33],[16.937,50.342],[16.915,50.363],[16.911,50.389],[16.86,50.408],[16.881,50.442],[16.899,50.448],[16.908,50.449],[16.974,50.418],[16.998,50.428],[17.053,50.407],[17.111,50.405],[17.111,50.394],[17.124,50.394],[17.143,50.38],[17.184,50.39],[17.203,50.386],[17.201,50.364],[17.247,50.332],[17.282,50.319],[17.349,50.328],[17.338,50.313],[17.354,50.308],[17.348,50.287],[17.338,50.283],[17.351,50.264],[17.363,50.264],[17.366,50.282],[17.386,50.283],[17.407,50.274],[17.421,50.277],[17.43,50.254],[17.438,50.252],[17.455,50.257],[17.456,50.27],[17.496,50.275],[17.563,50.27],[17.592,50.279],[17.612,50.266],[17.651,50.278],[17.686,50.299],[17.687,50.328],[17.713,50.323],[17.729,50.303],[17.752,50.3],[17.726,50.273],[17.725,50.257],[17.765,50.236],[17.758,50.207],[17.741,50.202],[17.717,50.206],[17.705,50.185],[17.626,50.169],[17.604,50.171],[17.593,50.16],[17.611,50.14],[17.64,50.131],[17.65,50.111],[17.677,50.103],[17.683,50.117],[17.697,50.117],[17.731,50.097],[17.729,50.088],[17.749,50.079],[17.757,50.059],[17.771,50.049],[17.777,50.02],[17.828,50.011],[17.837,50.004],[17.826,49.994],[17.869,49.972],[17.89,49.98],[17.919,49.978],[17.954,50.005],[17.983,50.005],[18.005,50.018],[18.007,50.011],[18.035,50.011],[18.045,50.005],[18.044,50.037],[18.025,50.039],[18.013,50.03],[18.004,50.039],[18.005,50.053],[18.034,50.066],[18.062,50.059],[18.066,50.048],[18.089,50.044],[18.086,50.032],[18.103,50.023],[18.095,50.012],[18.116,49.995],[18.134,49.997],[18.154,49.982],[18.169,49.986],[18.173,50],[18.193,49.995],[18.207,49.998],[18.214,49.972],[18.276,49.965],[18.279,49.94],[18.318,49.916],[18.33,49.931],[18.34,49.926],[18.35,49.93],[18.333,49.949],[18.377,49.936],[18.431,49.938],[18.433,49.928],[18.463,49.922],[18.491,49.903],[18.524,49.899],[18.547,49.909],[18.539,49.926],[18.56,49.918],[18.573,49.922],[18.58,49.906],[18.566,49.883],[18.57,49.873],[18.606,49.862],[18.584,49.852],[18.59,49.846],[18.569,49.829],[18.593,49.802],[18.613,49.755],[18.629,49.747],[18.625,49.722],[18.653,49.708],[18.667,49.71],[18.668,49.703],[18.71,49.704],[18.717,49.684],[18.741,49.677],[18.781,49.685],[18.809,49.675],[18.806,49.651],[18.823,49.604],[18.829,49.595],[18.839,49.595],[18.832,49.584],[18.837,49.563],[18.859,49.551],[18.857,49.538],[18.837,49.524],[18.851,49.517],[18.808,49.515],[18.754,49.488],[18.712,49.502],[18.688,49.501],[18.678,49.508],[18.618,49.495],[18.603,49.497],[18.597,49.51],[18.553,49.503],[18.535,49.49],[18.548,49.468],[18.49,49.433],[18.494,49.428],[18.482,49.424],[18.476,49.409],[18.456,49.403],[18.45,49.394],[18.404,49.397],[18.416,49.368],[18.379,49.331],[18.301,49.31],[18.298,49.305],[18.184,49.287],[18.184,49.27],[18.147,49.248],[18.144,49.229],[18.156,49.23],[18.155,49.216],[18.131,49.189],[18.137,49.161],[18.119,49.153],[18.107,49.134],[18.122,49.118],[18.11,49.114],[18.116,49.09],[18.092,49.067],[18.095,49.059],[18.057,49.029],[18.03,49.027],[18.024,49.021],[17.991,49.028],[17.924,49.02],[17.914,49.011],[17.885,48.928],[17.869,48.923],[17.849,48.928],[17.781,48.925],[17.783,48.917],[17.703,48.86],[17.633,48.855],[17.621,48.842],[17.602,48.841],[17.589,48.825],[17.57,48.824],[17.555,48.832],[17.553,48.82],[17.528,48.812],[17.516,48.818],[17.519,48.829],[17.51,48.82],[17.477,48.841],[17.453,48.847],[17.397,48.813],[17.378,48.819],[17.361,48.814],[17.325,48.836],[17.322,48.845],[17.306,48.844],[17.278,48.86],[17.202,48.878],[17.154,48.845],[17.111,48.831],[17.089,48.786],[17.043,48.764],[16.998,48.709],[16.997,48.692],[16.968,48.669],[16.97,48.646],[16.957,48.624],[16.94,48.617],[16.919,48.622],[16.928,48.639],[16.919,48.65],[16.923,48.67],[16.91,48.676],[16.919,48.693],[16.902,48.718],[16.886,48.716],[16.879,48.723],[16.869,48.712],[16.842,48.712],[16.834,48.717],[16.822,48.71],[16.805,48.712],[16.8,48.706],[16.79,48.714],[16.757,48.717],[16.747,48.732],[16.737,48.729],[16.725,48.738],[16.683,48.728],[16.674,48.741],[16.678,48.766],[16.664,48.781],[16.642,48.786],[16.629,48.78],[16.594,48.783],[16.582,48.792],[16.565,48.794],[16.541,48.814],[16.519,48.798],[16.46,48.809],[16.435,48.766],[16.419,48.759],[16.41,48.743],[16.389,48.739],[16.378,48.728],[16.36,48.728],[16.343,48.746],[16.33,48.731],[16.278,48.742],[16.263,48.737],[16.154,48.749],[16.15,48.743],[16.103,48.745],[15.994,48.779],[15.95,48.805],[15.958,48.823],[15.942,48.828],[15.935,48.819],[15.924,48.825],[15.931,48.834],[15.92,48.839],[15.893,48.835],[15.893,48.843],[15.905,48.839],[15.898,48.848],[15.885,48.842],[15.877,48.86],[15.864,48.852],[15.843,48.86],[15.851,48.869],[15.84,48.878],[15.828,48.871],[15.78,48.875],[15.754,48.852],[15.709,48.861],[15.69,48.856],[15.656,48.881],[15.63,48.885],[15.612,48.898],[15.578,48.896],[15.513,48.914],[15.502,48.936],[15.468,48.952],[15.456,48.945],[15.425,48.952],[15.367,48.982],[15.332,48.985],[15.322,48.976],[15.306,48.978],[15.279,48.995],[15.281,48.979],[15.262,48.954],[15.224,48.96],[15.19,48.943],[15.177,48.948],[15.16,48.942],[15.155,48.946],[15.17,48.962],[15.162,48.978],[15.151,48.981],[15.156,48.993],[15.133,49.001],[15.103,48.994],[15.065,49],[15.065,49.014],[15.041,49.011],[15.021,49.021],[14.99,49.01],[15.001,49.004],[14.998,48.992],[14.985,48.987],[14.976,48.971],[14.987,48.936],[14.979,48.928],[14.993,48.904],[14.984,48.875],[14.973,48.875],[14.973,48.853],[14.985,48.842],[14.968,48.837],[14.953,48.79],[14.979,48.78],[14.98,48.772],[14.956,48.758],[14.918,48.77],[14.888,48.77],[14.881,48.78],[14.857,48.776],[14.843,48.784],[14.826,48.784],[14.809,48.779],[14.812,48.761],[14.8,48.747],[14.808,48.734],[14.774,48.712],[14.737,48.699],[14.727,48.687],[14.712,48.65],[14.722,48.638],[14.714,48.617],[14.721,48.602],[14.702,48.583],[14.663,48.582],[14.654,48.604],[14.646,48.61],[14.626,48.605],[14.61,48.628],[14.562,48.603],[14.547,48.615],[14.503,48.617],[14.47,48.648],[14.444,48.643],[14.456,48.625],[14.431,48.589],[14.386,48.593],[14.388,48.572],[14.358,48.575],[14.353,48.562],[14.333,48.552],[14.324,48.564],[14.296,48.568],[14.272,48.581],[14.241,48.578],[14.194,48.593],[14.164,48.589],[14.154,48.596],[14.13,48.598],[14.116,48.589],[14.096,48.592],[14.097,48.6],[14.072,48.6],[14.067,48.595],[14.069,48.607],[14.054,48.604],[14.042,48.613],[14.048,48.627],[14.029,48.626],[14.011,48.64],[14.024,48.653],[14.054,48.653],[14.06,48.673],[14.034,48.677],[14.003,48.709],[13.956,48.714],[13.876,48.767],[13.813,48.774],[13.803,48.781],[13.815,48.797],[13.788,48.825],[13.793,48.83],[13.764,48.834],[13.738,48.886],[13.717,48.878],[13.671,48.88],[13.622,48.939],[13.629,48.949],[13.61,48.944],[13.61,48.939],[13.59,48.953],[13.584,48.969],[13.548,48.967],[13.529,48.974],[13.507,48.969],[13.508,48.942],[13.498,48.941],[13.426,48.972],[13.403,48.987],[13.409,49.003],[13.392,49.042],[13.397,49.051],[13.376,49.058],[13.344,49.089],[13.289,49.119],[13.236,49.114],[13.183,49.134],[13.17,49.144],[13.171,49.174],[13.11,49.203],[13.114,49.218],[13.086,49.229],[13.081,49.247],[13.06,49.25],[13.055,49.264],[13.034,49.264],[13.026,49.279],[13.029,49.304],[13.007,49.306],[12.973,49.334],[12.945,49.344],[12.88,49.35],[12.889,49.333],[12.877,49.332],[12.848,49.344],[12.803,49.342],[12.779,49.348],[12.782,49.359],[12.758,49.375],[12.758,49.395],[12.715,49.414],[12.709,49.425],[12.679,49.426],[12.656,49.435],[12.653,49.46],[12.634,49.476],[12.644,49.485],[12.644,49.523],[12.636,49.532],[12.621,49.527],[12.589,49.538],[12.595,49.542],[12.574,49.559],[12.577,49.586],[12.564,49.597],[12.561,49.62],[12.528,49.618],[12.534,49.626],[12.523,49.629],[12.529,49.64],[12.517,49.645],[12.53,49.666],[12.522,49.686],[12.491,49.686],[12.484,49.694],[12.442,49.704],[12.426,49.731],[12.406,49.74],[12.403,49.762],[12.473,49.786],[12.464,49.81],[12.473,49.815],[12.473,49.834],[12.483,49.842],[12.498,49.838],[12.498,49.857],[12.512,49.859],[12.522,49.882],[12.55,49.902],[12.548,49.919],[12.475,49.939],[12.47,49.948],[12.5,49.972],[12.49,49.982],[12.477,49.981],[12.461,49.995],[12.431,49.984],[12.432,50.003],[12.402,50.005],[12.4,50.015],[12.367,50.017],[12.34,50.039],[12.326,50.033],[12.317,50.053],[12.299,50.059],[12.279,50.055],[12.271,50.061],[12.262,50.058],[12.275,50.076],[12.247,50.098],[12.231,50.094],[12.229,50.102],[12.21,50.102],[12.201,50.109],[12.195,50.143],[12.216,50.168],[12.207,50.169],[12.201,50.189],[12.189,50.196],[12.197,50.199],[12.183,50.199],[12.175,50.213],[12.16,50.211],[12.162,50.223],[12.145,50.23],[12.151,50.236],[12.127,50.232],[12.091,50.252],[12.102,50.256],[12.098,50.262],[12.14,50.278],[12.123,50.291],[12.126,50.307],[12.105,50.315],[12.105,50.322],[12.125,50.315],[12.147,50.322],[12.185,50.322],[12.187,50.312],[12.201,50.309],[12.201,50.273],[12.254,50.271],[12.266,50.25],[12.247,50.257],[12.239,50.246],[12.275,50.233],[12.287,50.225],[12.278,50.223],[12.294,50.221],[12.283,50.213],[12.288,50.203],[12.275,50.197],[12.29,50.185],[12.289,50.177],[12.334,50.172],[12.323,50.182],[12.338,50.192],[12.323,50.207],[12.327,50.219],[12.335,50.217],[12.331,50.242],[12.349,50.236],[12.359,50.242],[12.353,50.263],[12.371,50.285],[12.4,50.294],[12.398,50.321],[12.431,50.323],[12.442,50.342],[12.469,50.355],[12.481,50.347],[12.49,50.35],[12.486,50.371],[12.512,50.397],[12.6,50.406],[12.617,50.416],[12.647,50.411],[12.673,50.417],[12.707,50.397],[12.708,50.408],[12.734,50.432],[12.795,50.449],[12.81,50.431],[12.807,50.443],[12.819,50.46],[12.948,50.404],[12.942,50.412],[12.985,50.42],[13.02,50.447],[13.032,50.51],[13.043,50.512],[13.056,50.501],[13.085,50.5],[13.133,50.519],[13.137,50.506],[13.195,50.503],[13.195,50.516],[13.229,50.55],[13.223,50.563],[13.248,50.592],[13.279,50.593],[13.291,50.575],[13.323,50.581],[13.325,50.608],[13.335,50.607],[13.377,50.627],[13.371,50.651],[13.392,50.647],[13.415,50.617],[13.465,50.602],[13.498,50.632],[13.524,50.639],[13.526,50.649],[13.513,50.654],[13.53,50.668],[13.54,50.668],[13.544,50.678],[13.525,50.704],[13.552,50.714],[13.603,50.71],[13.627,50.716],[13.625,50.723],[13.642,50.729],[13.665,50.732],[13.707,50.717],[13.708,50.725],[13.728,50.734],[13.741,50.727],[13.758,50.736],[13.807,50.733],[13.827,50.724],[13.855,50.727],[13.862,50.743],[13.88,50.738],[13.899,50.745],[13.903,50.753],[13.887,50.77],[13.901,50.793],[13.939,50.79],[13.956,50.801],[13.954,50.808],[13.991,50.82],[14.03,50.804],[14.041,50.811],[14.078,50.812],[14.09,50.826],[14.224,50.859],[14.236,50.876],[14.233,50.888],[14.267,50.895],[14.305,50.884],[14.349,50.893],[14.349,50.901],[14.388,50.899],[14.386,50.917],[14.402,50.924],[14.397,50.936],[14.316,50.952],[14.317,50.961],[14.303,50.965],[14.328,50.973],[14.33,50.982],[14.313,50.985],[14.286,50.977],[14.259,50.988],[14.269,51],[14.261,51.009],[14.28,51.014],[14.286,51.027],[14.274,51.04],[14.288,51.039]];

const jeUvnitr = (oblast, [x, y]) => oblast.reduce((uvnitr, [ax, ay], i) => {
  const [bx, by] = oblast[(i || oblast.length) - 1];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !uvnitr : uvnitr;
}, false);

/** Zasahuje mapa aspoň kouskem do Česka? */
const vCesku = (z) => z.obrys.some((b) => jeUvnitr(HRANICE_CESKA, b)) || HRANICE_CESKA.some((b) => jeUvnitr(z.obrys, b));

/** Rozsah bodů ve směru otočeném o daný úhel: [min, max] podél a napříč. */
function rozsah(body, uhel) {
  const c = Math.cos(uhel);
  const s = Math.sin(uhel);
  const r = [Infinity, -Infinity, Infinity, -Infinity];
  body.forEach(([x, y]) => {
    const u = x * c + y * s;
    const v = y * c - x * s;
    r[0] = Math.min(r[0], u); r[1] = Math.max(r[1], u);
    r[2] = Math.min(r[2], v); r[3] = Math.max(r[3], v);
  });
  return r;
}

/** Část mnohoúhelníku, kde a·x + b·y ≤ c. */
function orizni(body, a, b, c) {
  return body.flatMap((p, i) => {
    const q = body[(i + 1) % body.length];
    const dp = a * p[0] + b * p[1] - c;
    const dq = a * q[0] + b * q[1] - c;
    const prusecik = [p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)];
    if (dp <= 0) return dq <= 0 ? [p] : [p, prusecik];
    return dq <= 0 ? [prusecik] : [];
  });
}

/**
 * Jednoduché území kolem obrysu, vždy s přesahem na každou stranu.
 * Stahovač dostane obdélník podle severu. U úzkých úhlopříčných tvarů by zabral hodně místa navíc,
 * proto se mu seříznou rohy podle nejmenšího natočeného obdélníku.
 * Sprintovka dělá mapu vždy pro celý obdélník v síti S-JTSK, dostane proto obdélník natočený podle ní.
 */
function uzemiProOmapu(z) {
  const [[z1, j1], [v1, s1]] = z.meze;
  const lon0 = (z1 + v1) / 2;
  const lat0 = (j1 + s1) / 2;
  const mx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const my = 111195;
  const metry = z.obrys.map(([x, y]) => [(x - lon0) * mx, (y - lat0) * my]);
  const plochaS = ([a, b, c, d]) => (b - a + 2 * OMAPA_PRESAH) * (d - c + 2 * OMAPA_PRESAH);
  const sit = (0.76 * (24.833 - lon0) * Math.PI) / 180; // natočení sítě S-JTSK proti severu, v Česku 4 až 10 stupňů

  // Velikost měří omapa.cz v síti S-JTSK.
  const vysledek = (body) => {
    const [a, b, c, d] = rozsah(body, sit);
    const sirka = b - a + 2 * OMAPA_OKRAJ;
    const vyska = d - c + 2 * OMAPA_OKRAJ;
    return {
      adresa: body.map(([x, y]) => `${(lon0 + x / mx).toFixed(5)},${(lat0 + y / my).toFixed(5)}`).join(';'),
      strana: Math.max(sirka, vyska),
      plocha: (sirka * vyska) / 1e6,
    };
  };

  const rovny = rozsah(metry, 0);
  const [x1, x2, y1, y2] = rovny.map((h, i) => h + (i % 2 ? OMAPA_PRESAH : -OMAPA_PRESAH));
  let body = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
  let uhel = 0;
  let nejmensi = plochaS(rovny);
  for (let st = 1; st < 90; st += 1) {
    const p = plochaS(rozsah(metry, (st * Math.PI) / 180));
    if (p < nejmensi) { nejmensi = p; uhel = (st * Math.PI) / 180; }
  }
  if (nejmensi < OMAPA_UHLOPRICNE * plochaS(rovny)) {
    const c = Math.cos(uhel);
    const s = Math.sin(uhel);
    const [u1, u2, w1, w2] = rozsah(metry, uhel);
    body = orizni(body, c, s, u2 + OMAPA_PRESAH);
    body = orizni(body, -c, -s, OMAPA_PRESAH - u1);
    body = orizni(body, -s, c, w2 + OMAPA_PRESAH);
    body = orizni(body, s, -c, OMAPA_PRESAH - w1);
  }

  const [a1, a2, b1, b2] = rozsah(metry, sit).map((h, i) => h + (i % 2 ? OMAPA_PRESAH : -OMAPA_PRESAH));
  const zeSite = ([u, v]) => [u * Math.cos(sit) - v * Math.sin(sit), u * Math.sin(sit) + v * Math.cos(sit)];
  return {
    podklady: vysledek(body),
    sprintovka: vysledek([[a1, b1], [a2, b1], [a2, b2], [a1, b2]].map(zeSite)),
  };
}

/** Embarga druh závodu neuvádějí spolehlivě, sprint se u nich pozná podle názvu. */
const jeSprint = (z) => z.sport === 'sprint' || (druh(z) === REZIMY.archiv && typMapy(z) === SPORTY.sprint) || (druh(z) === REZIMY.embarga && /sprint/i.test(z.nazev));

/** Řádek s odkazy na nástroje omapa.cz, které rovnou otevřou území záznamu. Bez obrysu je prázdný. */
function naOmapu(z) {
  const obal = prvek('div', undefined, { className: 'popup-odkazy' });
  if (!z.meze) return obal;
  obal.append('Na omapa.cz:');
  const { podklady, sprintovka } = uzemiProOmapu(z);
  if (!vCesku(z)) {
    obal.append(odkaz('Map starter', `${OMAPA}/world/?uzemi=${podklady.adresa}`));
    if (podklady.strana > OMAPA_MAX_STRANA || podklady.plocha > OMAPA_MAX_SPRINT) {
      obal.append(prvek('span', '(zmenšete tam území pod 5 km a 10 km²)'));
    }
    return obal;
  }
  const odkazy = [
    odkaz('Podklady', `${OMAPA}/stahovacpodkladu/?uzemi=${podklady.adresa}`),
    odkaz('Sprintovka', `${OMAPA}/sprintovka/?uzemi=${sprintovka.adresa}`),
  ];
  obal.append(...(jeSprint(z) ? odkazy.reverse() : odkazy));
  const velkePodklady = podklady.strana > OMAPA_MAX_STRANA;
  const velkaSprintovka = sprintovka.strana > OMAPA_MAX_STRANA || sprintovka.plocha > OMAPA_MAX_SPRINT;
  if (velkePodklady && velkaSprintovka) obal.append(prvek('span', '(zmenšete tam území pod 5 km)'));
  else if (velkaSprintovka) obal.append(prvek('span', '(pro Sprintovku zmenšete pod 10 km²)'));
  else if (velkePodklady) obal.append(prvek('span', '(pro Podklady zmenšete pod 5 km)'));
  return obal;
}

/* ---------- Hotové mapy ---------- */

let prehledHotovych = null;
let hotove = {}; // naposledy načtený přehled pro značky v seznamu

/** Hotové mapy podle čísla embarga. Vytváří je workflow hotove-mapy, bez něj přehled na webu není. */
function hotoveMapy() {
  // Datum v adrese obejde mezipaměť hostingu, nové mapy vznikají nejvýš jednou denně.
  prehledHotovych ??= fetch(`mapy/prehled.json?${dnes}`, { cache: 'no-cache' }).then(async (r) => {
    if (r.status === 404) return {};
    if (!r.ok) throw new Error(`Hotové mapy: HTTP ${r.status}`);
    return (await r.json()).mapy;
  });
  prehledHotovych.catch(() => { prehledHotovych = null; }); // příště to zkusit znovu
  return prehledHotovych;
}

const ZDROJ_INTERVALU = {
  mapa: ' podle mapy ohlášené k závodu na portálu ČSOS',
  oris: ' podle ORISu',
  starsi: ' podle starší mapy ze stejného prostoru',
  vychozi: ', pořadatel interval zatím neuvedl',
};

/** Jméno staženého souboru: datum, název, klub a číslo embarga. Číslo odliší embarga se stejným datem i názvem. Stejné jméno má mapa v ZIPu (vytvor.mjs). */
const jmenoMapy = (e) => [e.do, slova(e.nazev).join('-').slice(0, 60).replace(/-$/, ''), ...slova(e.klub || ''), e.id].filter(Boolean).join('-');

async function vypisHotovouMapu(tento) {
  const obal = $('d-hotova');
  obal.replaceChildren();
  let mapa;
  try {
    mapa = (await hotoveMapy())[tento.embargo.id];
  } catch (chyba) {
    console.error(chyba);
    return;
  }
  if (detail !== tento) return; // mezitím uživatel otevřel jiné embargo
  const { embargo } = tento;
  if (!mapa) {
    if (!jeAktualni(embargo) || !embargo.meze || !vCesku(embargo)) return;
    obal.append(
      prvek('h3', 'Hotová mapa prostoru'),
      prvek('div', 'Zatím tu není. Mapy vznikají samy, automat jich každou noc vytvoří několik a začíná nejbližšími závody. Chybět může i proto, že si ji pořadatel nepřeje.'),
    );
    return;
  }
  const jmeno = jmenoMapy(embargo);
  const stahnout = (popis, pripona) => {
    const a = odkaz(`${popis} (${(mapa.velikosti[pripona] / 1e6).toLocaleString('cs-CZ', { maximumFractionDigits: 1 })} MB)`, `mapy/${mapa.soubory[pripona]}`);
    a.download = `${jmeno}.${pripona}`;
    return a;
  };
  const obrazek = `mapy/${mapa.soubory.jpg}`;
  const lesni = mapa.druh === 'les';
  const zdroje = lesni
    ? `Zdroje: ČÚZK (DMR 5G, ${mapa.porost ? 'DMP, ' : ''}ZABAGED, CC BY 4.0, upraveno).`
    : 'Zdroje: ČÚZK (CC BY 4.0, upraveno), DTM krajů ČR, © přispěvatelé OpenStreetMap (ODbL).';
  const nahled = odkazObrazek('', embargo, { obrazek, popis: `Automatická mapa ${lesni ? 's vrstevnicemi ' : ''}z omapa.cz, ${datum(mapa.vytvoreno)}. Není to mapa závodu.`, zdroje });
  nahled.append(prvek('img', undefined, { src: obrazek, alt: 'Zvětšit náhled mapy s vyznačeným embargem', loading: 'lazy' }));
  const soubory = prvek('div', undefined, { className: 'popup-odkazy' });
  soubory.append(mapa.soubory.zip ? 'Jen mapa:' : 'Stáhnout:', stahnout('OOMapper', 'omap'), stahnout('OCAD 2018 a novější', 'ocd'));
  const sPodklady = prvek('div', undefined, { className: 'popup-odkazy' });
  if (mapa.soubory.zip) sPodklady.append('Mapa s podklady:', stahnout('ZIP pro OOMapper i OCAD', 'zip'));
  const podil = Math.round(mapa.podilDtm * 100);
  const vrstevnice = mapa.interval
    ? ` ${lesni ? `Měřítko 1:${mapa.meritko.toLocaleString('cs-CZ')}. ` : ''}Vrstevnice po ${mapa.interval.toLocaleString('cs-CZ')} m${ZDROJ_INTERVALU[mapa.intervalZdroj] || ''}.` : '';
  const vznik = prvek('div', `Vytvořeno ${datum(mapa.vytvoreno)} ${lesni ? 'z dat ČÚZK a ze Stahovače podkladů' : 'Sprintovkou'} na `, { className: 'pod-nazvem' });
  vznik.append(
    odkaz('omapa.cz', `${OMAPA}/${lesni ? 'stahovacpodkladu' : 'sprintovka'}/`),
    lesni ? `. ${mapa.porost ? `Paseky a zelená (porost asi do ${mapa.verze >= 5 ? 10 : 6} m${mapa.verze >= 6 ? ', nedávno vyrostlý les do 18 m' : ''}) jsou odhad podle výšky porostu z leteckých snímků, hustotu vyššího lesa ani podrost mapa neukazuje.` : 'V mapě není hustota porostu.'} ${mapa.verze >= 3 ? `Srázy a drobné objekty jsou z dat ČÚZK, skály jsou odhad podle sklonu svahu. ${mapa.verze >= 4 ? 'Černá hranice zakázaných ploch je okraj pozemku, ne zaměřený plot. ' : ''}Chybí ploty, cesty` : 'Chybí srázy, skály i ploty, cesty'} a hranice lesa můžou být posunuté. ` : mapa.dtm
      ? `. Technická mapa kraje k ${datum(mapa.dtm)} je úplná na ${podil} % území, jinde můžou chybět ploty, zdi a průchody. `
      : '. Technická mapa kraje tu není, můžou chybět ploty, zdi a průchody. ',
    zdroje,
  );
  vznik.append(' Mapa se sama obnovuje jednou za měsíc a také když se změní embargo, interval vrstevnic nebo měřítko.');
  if (mapa.soubory.zip) {
    vznik.append(` V ZIPu je mapa a k ní připojené ortofoto 25 cm, stínovaný reliéf, vrstevnice po 0,5 m${mapa.dtm ? ', katastr a technická mapa kraje' : ' a katastr'}. V OCADu mají vrstevnice i nadmořskou výšku.`);
  }
  const text = prvek('div');
  text.append(prvek('p', `Vznikla automaticky, v terénu ji nikdo neověřil a není to mapa závodu.${vrstevnice}`), soubory, ...(mapa.soubory.zip ? [sPodklady] : []), vznik);
  const telo = prvek('div', undefined, { className: 'hotova' });
  telo.append(nahled, text);
  obal.append(prvek('h3', 'Hotová mapa prostoru'), telo);
}

/* ---------- Odkaz na konkrétní záznam ---------- */

/** Adresa záznamu za mřížkou: #embarga/123, #archiv/2018/123. Rok určuje, které období archivu se má stáhnout. */
function adresaZaznamu(z) {
  const jmeno = Object.keys(REZIMY).find((k) => REZIMY[k] === druh(z));
  return `#${[jmeno, z.rok, z.id].filter(Boolean).join('/')}`;
}

function zapisAdresu(z) {
  if (cil) return; // odkaz se ještě otevírá, při chybě musí jít stránku obnovit
  const nova = z ? adresaZaznamu(z) : `#${jmenoRezimu}`;
  if (nova !== (location.hash || '#embarga')) history.replaceState(null, '', nova);
}

/** Nastaví filtry tak, aby v nich byl záznam z odkazu. */
function pripravCil() {
  ['f-klub', 'f-sport', 'f-text'].forEach((id) => { $(id).value = ''; });
  if (jmenoRezimu !== 'archiv') return;
  $('f-rok').value = `${cil.rok}-${cil.rok}`;
  if (!$('f-rok').value) $('f-rok').value = rezim.vse;
}

/** Po načtení dat otevře záznam z odkazu. Když ve zvoleném období není, zkusí všechna. */
function otevriCil() {
  if (!cil) return;
  const { id } = cil;
  if (zobrazena.some((z) => z.id === id)) {
    vyberZeSeznamu(id);
    oznacRadek(true);
  } else if ($('f-rok').value !== rezim.vse) {
    $('f-rok').value = rezim.vse;
    nacti();
  } else {
    cil = null;
    zapisAdresu(null);
    $('pocet').textContent = 'Záznam z odkazu se nenašel.';
  }
}

function tlacitkoSdilet(z) {
  const b = prvek('button', 'Sdílet odkaz', { type: 'button', className: 'jako-odkaz' });
  b.addEventListener('click', async () => {
    const url = location.origin + location.pathname + adresaZaznamu(z);
    try {
      // Na mobilu nabídka sdílení, na počítači schránka.
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: z.nazev, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      b.textContent = 'Odkaz zkopírován';
      setTimeout(() => { b.textContent = 'Sdílet odkaz'; }, 2000);
    } catch (chyba) {
      if (chyba.name !== 'AbortError') window.prompt('Zkopírujte odkaz:', url); // AbortError: uživatel sdílení zavřel
    }
  });
  return b;
}

/* ---------- Start ---------- */

async function zvolRezim() {
  const [, jmeno, ...cisla] = location.hash.match(/^#(embarga|archiv|doma)(?:\/(\d+))?(?:\/(\d+))?$/) || [];
  const nove = jmeno || 'embarga';
  const id = Number(cisla[1] || cisla[0]);
  cil = id ? { id, rok: cisla[1] ? Number(cisla[0]) : 0 } : null;
  if (nove === jmenoRezimu) {
    zrusVyber();
    zvyrazni();
    oznacRadek(false);
    if (cil) {
      pripravCil();
      nacti();
    }
    return;
  }  jmenoRezimu = nove;
  rezim = REZIMY[nove];
  razeni = { ...rezim.razeni };
  zrusVyber();
  document.querySelectorAll('header nav a').forEach((a) => {
    if (a.hash === `#${nove}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('obal-sport').hidden = !rezim.sport;
  $('nadpis-skupiny').textContent = rezim.nadpisSkupiny || 'Klub';
  $('zdroj-csos').hidden = nove === 'doma';
  $('zdroj-doma').hidden = nove !== 'doma';
  $('f-text').value = '';
  $('f-text').placeholder = rezim.hledat;
  $('f-klub').replaceChildren(moznost('', 'Všechny'));
  $('f-sport').replaceChildren(moznost('', 'Všechny'));
  zaznamy = [];
  zobrazena = [];
  vykresliHlavicku();
  vykresliSeznam();
  vykresliMapu();
  $('prazdno').hidden = true;
  $('stari').textContent = '';
  await naplnObdobi().catch(() => {}); // chybu stahování ohlásí nacti()
  if (jmenoRezimu !== nove) return;
  if (cil) pripravCil();
  nacti();
}

function ovladani() {
  $('f-rok').addEventListener('input', nacti);
  ['f-klub', 'f-sport'].forEach((id) => $(id).addEventListener('input', filtruj));
  let casovac;
  $('f-text').addEventListener('input', () => {
    clearTimeout(casovac);
    casovac = setTimeout(filtruj, 150);
  });
  $('filtry').addEventListener('submit', (ev) => ev.preventDefault());
  $('csv').addEventListener('click', stahniCsv);
  $('prepinac').addEventListener('click', () => prepni(!document.body.classList.contains('mapa')));
  $('seznam').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr');
    if (tr && !ev.target.closest('a')) vyberZeSeznamu(Number(tr.dataset.id));
  });
  $('zpet').addEventListener('click', zavriDetail);
  $('b-novinky').addEventListener('click', () => $('novinky').showModal());
  $('novinky').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) ev.currentTarget.close(); // klik mimo okno
  });
  $('d-seznam').addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr');
    if (tr?.dataset.id && !ev.target.closest('a')) vyberMapuVDetailu(Number(tr.dataset.id));
  });
  document.querySelector('.tabulka').addEventListener('scroll', (ev) => {
    const t = ev.currentTarget;
    if (vykresleno < zobrazena.length && t.scrollTop + t.clientHeight > t.scrollHeight - 800) pridejRadky(vykresleno + DAVKA);
  });
  window.addEventListener('hashchange', zvolRezim);
}

ovladani();
ovladaniProhlizece();
// Seznam musí fungovat, i když se mapa nespustí (třeba bez WebGL).
try {
  pripravMapu();
} catch (chyba) {
  console.error(chyba);
  $('mapa').textContent = 'Mapu se v tomto prohlížeči nepodařilo spustit.';
}
zvolRezim();
