'use strict';

const PORTAL = 'https://mapy.ceskyorientak.cz/cs/maps/';
const SPORTY = { foot: 'OB', sprint: 'Sprint', mtbo: 'MTBO', ski: 'LOB', trail: 'Trail', other: 'Neurčeno' };
const CR = [[12.0, 48.5], [18.95, 51.1]];

const $ = (id) => document.getElementById(id);
const dnes = new Date().toLocaleDateString('sv-SE'); // RRRR-MM-DD v místním čase
const porovnej = new Intl.Collator('cs', { numeric: true }).compare;
const bezDiakritiky = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

let embarga = [];
let zobrazena = [];
let vybrane = null;
let razeni = { podle: 'do', smer: 1 };
let mapa = null;
let mapaHotova = false;
let popup = null;

const datum = (iso) => (iso ? iso.split('-').reverse().map(Number).join('. ') : 'bez data');
const jeAktualni = (e) => e.do !== null && e.do >= dnes;
const sport = (e) => SPORTY[e.sport] || e.sport || 'Neurčeno';

function prvek(znacka, text, vlastnosti = {}) {
  const el = document.createElement(znacka);
  if (text !== undefined) el.textContent = text;
  return Object.assign(el, vlastnosti);
}

/* ---------- Filtry a seznam ---------- */

function naplnFiltry() {
  const roky = [...new Set(embarga.map((e) => (e.do ? e.do.slice(0, 4) : 'bez')))]
    .filter((r) => r !== 'bez').sort().reverse();
  const moznost = (hodnota, text) => new Option(text, hodnota);

  $('f-rok').append(moznost('aktualni', 'Aktuální'), ...roky.map((r) => moznost(r, r)), moznost('', 'Všechny roky'));

  const kluby = [...new Set(embarga.map((e) => e.klub).filter(Boolean))].sort(porovnej);
  $('f-klub').append(moznost('', 'Všechny'), ...kluby.map((k) => moznost(k, k)));

  const sporty = [...new Set(embarga.map(sport))].sort(porovnej);
  $('f-sport').append(moznost('', 'Všechny'), ...sporty.map((s) => moznost(s, s)));
}

function filtruj() {
  const rok = $('f-rok').value;
  const klub = $('f-klub').value;
  const sp = $('f-sport').value;
  const text = bezDiakritiky($('f-text').value.trim());

  zobrazena = embarga.filter((e) =>
    (rok === '' || (rok === 'aktualni' ? jeAktualni(e) : (e.do || '').startsWith(rok))) &&
    (!klub || e.klub === klub) &&
    (!sp || sport(e) === sp) &&
    (!text || bezDiakritiky(e.nazev).includes(text)));

  serad();
  if (vybrane !== null && !zobrazena.some((e) => e.id === vybrane)) zrusVyber();
  vykresliSeznam();
  vykresliMapu();
}

function serad() {
  const { podle, smer } = razeni;
  zobrazena.sort((a, b) => {
    // Prázdné hodnoty patří na konec bez ohledu na směr řazení.
    if (!a[podle] || !b[podle]) return (a[podle] ? 0 : 1) - (b[podle] ? 0 : 1);
    return smer * porovnej(a[podle], b[podle]) || porovnej(a.do || '', b.do || '');
  });
}

function vykresliSeznam() {
  const n = zobrazena.length;
  $('pocet').textContent = n + (n === 1 ? ' embargo' : n >= 2 && n <= 4 ? ' embarga' : ' embarg');
  $('prazdno').hidden = n > 0;
  $('csv').disabled = n === 0;

  $('seznam').replaceChildren(...zobrazena.map((e) => {
    const radek = prvek('tr');
    radek.dataset.id = e.id;
    radek.classList.toggle('stary', !jeAktualni(e));
    radek.classList.toggle('vybrany', e.id === vybrane);
    const nazev = prvek('td');
    nazev.append(prvek('button', e.nazev, { type: 'button' }));
    if (!e.obrys.length) nazev.append(' (na portálu chybí obrys)');
    radek.append(prvek('td', datum(e.do)), nazev, prvek('td', e.klub || '–'));
    return radek;
  }));
}

function oznacRadek(posunout) {
  for (const r of $('seznam').children) {
    const ano = Number(r.dataset.id) === vybrane;
    r.classList.toggle('vybrany', ano);
    if (ano && posunout) r.scrollIntoView({ block: 'center' });
  }
}

function zrusVyber() {
  vybrane = null;
  if (popup) popup.remove();
}

/* ---------- Mapa ---------- */

function meze(seznam) {
  const b = new maplibregl.LngLatBounds();
  seznam.forEach((e) => e.obrys.forEach((bod) => b.extend(bod)));
  return b;
}

function geojson(typ) {
  return {
    type: 'FeatureCollection',
    features: zobrazena.filter((e) => e.obrys.length).map((e) => ({
      type: 'Feature',
      id: e.id,
      properties: { id: e.id, aktualni: jeAktualni(e) },
      geometry: typ === 'bod'
        ? { type: 'Point', coordinates: meze([e]).getCenter().toArray() }
        : { type: 'Polygon', coordinates: [e.obrys] },
    })),
  };
}

function vykresliMapu() {
  if (!mapaHotova) return;
  mapa.getSource('plochy').setData(geojson('plocha'));
  mapa.getSource('body').setData(geojson('bod'));
  zvyrazni();
}

function zvyrazni() {
  if (!mapaHotova) return;
  mapa.setFilter('vyber', ['==', ['get', 'id'], vybrane ?? -1]);
}

function obsahPopupu(seznam) {
  const obal = prvek('div');
  seznam.forEach((e) => {
    const p = prvek('div', undefined, { className: 'popup-polozka' });
    p.append(
      prvek('strong', e.nazev),
      prvek('div', `Embargo do: ${datum(e.do)}`),
      prvek('div', [e.klub && `Klub: ${e.klub}`, `Sport: ${sport(e)}`].filter(Boolean).join(', ')),
      prvek('a', 'Záznam na portálu ČSOS', { href: `${PORTAL}${e.id}/fusion`, target: '_blank', rel: 'noopener' }),
    );
    obal.append(p);
  });
  return obal;
}

function ukazPopup(poloha, seznam) {
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ maxWidth: '300px' })
    .setLngLat(poloha).setDOMContent(obsahPopupu(seznam)).addTo(mapa);
}

function vyberZeSeznamu(id) {
  const e = embarga.find((x) => x.id === id);
  vybrane = id;
  oznacRadek(false);
  if (!mapaHotova || !e.obrys.length) return;
  prepni(true);
  zvyrazni();
  const b = meze([e]);
  mapa.fitBounds(b, { padding: 70, maxZoom: 14, duration: 700 });
  ukazPopup([b.getCenter().lng, b.getNorth()], [e]);
}

function prepni(naMapu) {
  document.body.classList.toggle('mapa', naMapu);
  $('prepinac').textContent = naMapu ? 'Zobrazit seznam' : 'Zobrazit mapu';
  if (mapa) mapa.resize();
}

function pripravMapu() {
  const cuzk = (sluzba) => `https://ags.cuzk.gov.cz/arcgis1/rest/services/${sluzba}/MapServer/tile/{z}/{y}/{x}`;
  const zdrojCuzk = '© <a href="https://cuzk.gov.cz/">ČÚZK</a>';
  const rastr = (url, maxzoom, attribution) => ({ type: 'raster', tiles: [url], tileSize: 256, maxzoom, attribution });

  mapa = new maplibregl.Map({
    container: 'mapa',
    bounds: CR,
    dragRotate: false,
    pitchWithRotate: false,
    style: {
      version: 8,
      sources: {
        ztm: rastr(cuzk('ZTM_WM'), 17, zdrojCuzk),
        orto: rastr(cuzk('ORTOFOTO_WM'), 18, zdrojCuzk),
        osm: rastr('https://tile.openstreetmap.org/{z}/{x}/{y}.png', 19, '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'),
      },
      layers: ['ztm', 'orto', 'osm'].map((id) => ({
        id, type: 'raster', source: id, layout: { visibility: id === $('f-podklad').value ? 'visible' : 'none' },
      })),
    },
  });
  mapa.touchZoomRotate.disableRotation();
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  mapa.addControl(new maplibregl.ScaleControl());

  mapa.on('load', () => {
    const barva = ['case', ['get', 'aktualni'], '#c62828', '#5b665f'];
    const prazdne = { type: 'FeatureCollection', features: [] };
    mapa.addSource('plochy', { type: 'geojson', data: prazdne });
    mapa.addSource('body', { type: 'geojson', data: prazdne });
    mapa.addLayer({ id: 'vypln', type: 'fill', source: 'plochy', paint: { 'fill-color': barva, 'fill-opacity': 0.25 } });
    mapa.addLayer({ id: 'obrys', type: 'line', source: 'plochy', paint: { 'line-color': barva, 'line-width': 2 } });
    mapa.addLayer({ id: 'vyber', type: 'line', source: 'plochy', filter: ['==', ['get', 'id'], -1], paint: { 'line-color': '#1b5fae', 'line-width': 4 } });
    // Při pohledu na celou republiku jsou plochy příliš malé, proto je doplní body.
    mapa.addLayer({
      id: 'tecky', type: 'circle', source: 'body', maxzoom: 10,
      paint: { 'circle-color': barva, 'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 },
    });
    mapaHotova = true;
    vykresliMapu();
  });

  const klikaci = ['vypln', 'tecky'];
  mapa.on('click', (ev) => {
    if (!mapaHotova) return;
    const ids = new Set(mapa.queryRenderedFeatures(ev.point, { layers: klikaci }).map((f) => f.properties.id));
    const nalezena = zobrazena.filter((e) => ids.has(e.id));
    if (!nalezena.length) return;
    vybrane = nalezena[0].id;
    zvyrazni();
    oznacRadek(true);
    ukazPopup(ev.lngLat, nalezena);
  });
  klikaci.forEach((v) => {
    mapa.on('mouseenter', v, () => { mapa.getCanvas().style.cursor = 'pointer'; });
    mapa.on('mouseleave', v, () => { mapa.getCanvas().style.cursor = ''; });
  });

  $('f-podklad').addEventListener('change', (ev) => {
    ['ztm', 'orto', 'osm'].forEach((id) =>
      mapa.setLayoutProperty(id, 'visibility', id === ev.target.value ? 'visible' : 'none'));
  });
}

/* ---------- CSV ---------- */

function textCsv() {
  const bunka = (h) => {
    let s = String(h ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // Excel by text jinak vyhodnotil jako vzorec
    return `"${s.replace(/"/g, '""')}"`;
  };
  const radky = zobrazena.map((e) => [e.do, e.nazev, e.klub, sport(e), `${PORTAL}${e.id}/fusion`]);
  return '\uFEFF' + [['Embargo do', 'Závod', 'Klub', 'Sport', 'Odkaz'], ...radky]
    .map((r) => r.map(bunka).join(';')).join('\r\n');
}

function stahniCsv() {
  const url = URL.createObjectURL(new Blob([textCsv()], { type: 'text/csv;charset=utf-8' }));
  prvek('a', '', { href: url, download: 'embarga.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Start ---------- */

function ovladani() {
  $('filtry').addEventListener('input', filtruj);
  $('filtry').addEventListener('submit', (ev) => ev.preventDefault());
  $('csv').addEventListener('click', stahniCsv);
  $('prepinac').addEventListener('click', () => prepni(!document.body.classList.contains('mapa')));
  $('seznam').addEventListener('click', (ev) => {
    const radek = ev.target.closest('tr');
    if (radek) vyberZeSeznamu(Number(radek.dataset.id));
  });
  document.querySelectorAll('[data-razeni]').forEach((b) => b.addEventListener('click', () => {
    const podle = b.dataset.razeni;
    razeni = { podle, smer: razeni.podle === podle ? -razeni.smer : 1 };
    document.querySelectorAll('th').forEach((th) => th.removeAttribute('aria-sort'));
    b.parentElement.setAttribute('aria-sort', razeni.smer === 1 ? 'ascending' : 'descending');
    serad();
    vykresliSeznam();
  }));
}

async function start() {
  try {
    const odpoved = await fetch('data/embarga.json', { cache: 'no-cache' });
    if (!odpoved.ok) throw new Error(`HTTP ${odpoved.status}`);
    const data = await odpoved.json();
    embarga = data.embarga;
    const kdy = new Date(data.aktualizovano);
    $('stari').textContent = `Aktualizováno ${kdy.toLocaleString('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' })}.`;
    if (Date.now() - kdy > 3 * 864e5) $('stari').textContent += ' Pozor, data jsou starší než 3 dny.';
  } catch (chyba) {
    console.error(chyba);
    $('pocet').textContent = 'Embarga se nepodařilo načíst. Zkuste stránku obnovit.';
    $('csv').disabled = true;
    return;
  }
  naplnFiltry();
  ovladani();
  // Seznam musí fungovat, i když se mapa nespustí (třeba bez WebGL).
  try {
    pripravMapu();
  } catch (chyba) {
    console.error(chyba);
    $('mapa').textContent = 'Mapu se v tomto prohlížeči nepodařilo spustit.';
  }
  filtruj();
}

start();
