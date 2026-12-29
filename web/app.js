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

/** Odkaz na obrázek mapy. Běžné kliknutí otevře prohlížeč map, s Ctrl nebo prostředním tlačítkem nová karta. */
function odkazObrazek(text, z) {
  const [adresa] = obrazkyMapy(z);
  if (!adresa) return '–';
  const a = odkaz(text, adresa);
  a.addEventListener('click', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    ev.preventDefault();
    otevriProhlizec(z);
  });
  return a;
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
    sport: (z) => SPORTY[z.sport] || z.sport || 'Neurčeno',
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
    podNazvem: (z) => [z.misto, plochaKm(z)].filter(Boolean).join(', '),
    popis: (z) => [
      [`Rok: ${z.rok}`, meritko(z) && `měřítko ${meritko(z)}`, plochaKm(z) && `plocha ${plochaKm(z)}`].filter(Boolean).join(', '),
      z.misto && `Místo: ${z.misto}`,
      z.vydavatel && `Vydavatel: ${z.vydavatel}`,
    ].filter(Boolean),
    csv: {
      soubor: 'archiv-map.csv',
      hlavicka: ['Rok', 'Mapa', 'Místo', 'Klub', 'Vydavatel', 'Sport', 'Měřítko', 'Plocha (km²)', 'Číslo', 'Náhled', 'Odkaz'],
      radek: (z) => [z.rok, z.nazev, z.misto, z.klub, z.vydavatel, sport(z), z.meritko || '',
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
      const pod = druh(z).podNazvem?.(z);
      if (pod) td.append(prvek('div', pod, { className: 'pod-nazvem' }));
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
  );
  vypisZavody(tento);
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
    p.append(odkazy, stazeniObrysu(z));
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

function otevriProhlizec(z) {
  const adresy = obrazkyMapy(z);
  $('p-nazev').textContent = z.nazev;
  $('p-popis').textContent = druh(z).popis(z).join(', ');
  $('p-zdroj').replaceChildren(z.odkaz ? odkaz('Otevřít v osobním archivu', z.odkaz) : odkaz('Záznam na portálu ČSOS', odkazPortal(z)));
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
