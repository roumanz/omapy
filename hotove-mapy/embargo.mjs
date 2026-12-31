/**
 * Doplní do hotové mapy .omap obrys embarga s popisem.
 * Embargo má vlastní dva symboly a vlastní část mapy, takže jde v OOMapperu skrýt nebo smazat.
 */

const TYP_CARA = 1;
const TYP_TEXT = 4;
const KONEC_UZAVRENE_CARY = 18; // příznaky posledního bodu: uzavření (2) a konec tvaru (16)
const VELIKOST_POPISU = 10000; // tisíciny mm na papíře
const ODSTUP_POPISU = 4000;
const SIRKA_ZNAKU = 0.6; // průměrná šířka tučného znaku vůči velikosti písma

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const datum = (d) => d.split('-').reverse().map(Number).join('. ');

function najdi(text, vyraz, co) {
  const m = text.match(vyraz);
  if (!m) throw new Error(`V mapě chybí ${co}.`);
  return m;
}

/** Převod zeměpisných souřadnic na souřadnice mapy podle umístění zapsaného v souboru. */
export function prevodDoMapy(omap, proj4) {
  const [geo] = najdi(omap, /<georeferencing [\s\S]*?<\/georeferencing>/, 'umístění');
  const cislo = (nazev) => Number(najdi(geo, new RegExp(`${nazev}="([-\\d.]+)"`), nazev)[1]);
  const [, projekce] = najdi(geo, /<projected_crs[^>]*>\s*<spec[^>]*>([^<]+)</, 'souřadnicový systém');
  const [, x0, y0] = najdi(geo, /<ref_point x="([-\d.]+)" y="([-\d.]+)"/, 'referenční bod').map(Number);
  const doSite = proj4('EPSG:4326', projekce);
  const metruNaMm = (cislo('scale') / 1000) * cislo('grid_scale_factor');
  const uhel = (cislo('grivation') * Math.PI) / 180;
  const cos = Math.cos(uhel);
  const sin = Math.sin(uhel);
  return ([lon, lat]) => {
    const [x, y] = doSite.forward([lon, lat]);
    const dx = x - x0;
    const dy = y - y0;
    return [
      Math.round(((dx * cos - dy * sin) / metruNaMm) * 1000),
      Math.round((-(dx * sin + dy * cos) / metruNaMm) * 1000), // osa y míří v mapě dolů
    ];
  };
}

/** Nejvyšší místo kresby v pásu nad zadaným místem, aby popis neležel přes mapu. */
function horniOkraj(omap, stred, pulSirky, vychozi) {
  let okraj = vychozi;
  for (const [, obsah] of omap.matchAll(/<coords count="\d+">([^<]*)</g)) {
    for (const bod of obsah.split(';')) {
      const [x, y] = bod.trim().split(' ').map(Number);
      if (y < okraj && Math.abs(x - stred) <= pulSirky) okraj = y;
    }
  }
  return okraj;
}

/** @param {{nazev: string, klub?: string, do: string, obrys: number[][]}} embargo */
export function doplnEmbargo(omap, embargo, proj4) {
  if (omap.includes('code="992"')) throw new Error('Mapa už embargo obsahuje.');
  const doMapy = prevodDoMapy(omap, proj4);
  const body = embargo.obrys.map(doMapy);
  const [prvni, posledni] = [body[0], body[body.length - 1]];
  if (prvni[0] !== posledni[0] || prvni[1] !== posledni[1]) body.push(prvni);

  const barva = (zacatek) => najdi(omap, new RegExp(`<color priority="(\\d+)" name="${zacatek}`), `barva ${zacatek}`)[1];
  const fialova = barva('Fialová horní');
  const bila = barva('(?:Bílá – tratě|Bílá – železnice)'); // sprintová, nebo lesní sada symbolů
  const pocetSymbolu = Number(najdi(omap, /<symbols count="(\d+)"/, 'seznam symbolů')[1]);
  const pocetCasti = Number(najdi(omap, /<parts count="(\d+)"/, 'seznam částí')[1]);

  const symboly = `<symbol type="2" id="${pocetSymbolu}" code="992" name="Embargo: hranice prostoru">`
    + `<line_symbol color="${fialova}" line_width="1500" minimum_length="0" join_style="2" cap_style="0" start_offset="0" end_offset="0"`
    + ' dashed="true" segment_length="4000" end_length="0" show_at_least_one_symbol="true" minimum_mid_symbol_count="0"'
    + ' minimum_mid_symbol_count_when_closed="0" dash_length="8000" break_length="3000" dashes_in_group="1"'
    + ' in_group_break_length="500" mid_symbols_per_spot="1" mid_symbol_distance="0"/></symbol>\n'
    + `<symbol type="8" id="${pocetSymbolu + 1}" code="993" name="Embargo: popis"><text_symbol icon_text="E">`
    + `<font family="Arial" size="${VELIKOST_POPISU}" bold="true"/><text color="${fialova}" line_spacing="1.1" paragraph_spacing="0"`
    + ` character_spacing="0" kerning="true"/><framing color="${bila}" mode="1" line_half_width="800"/></text_symbol></symbol>\n`;

  const [nejvyssi] = [...body].sort((a, b) => a[1] - b[1]);
  const popis = `EMBARGO do ${datum(embargo.do)}\n${embargo.nazev}${embargo.klub ? ` (${embargo.klub})` : ''}`;
  const pulSirky = (Math.max(...popis.split('\n').map((r) => r.length)) * SIRKA_ZNAKU * VELIKOST_POPISU) / 2;
  const okraj = horniOkraj(omap, nejvyssi[0], pulSirky, nejvyssi[1]);
  const cara = body.map(([x, y], i) => `${x} ${y}${i === body.length - 1 ? ` ${KONEC_UZAVRENE_CARY}` : ''};`).join('');
  const cast = '<part name="Embargo"><objects count="2">\n'
    + `<object type="${TYP_CARA}" symbol="${pocetSymbolu}"><coords count="${body.length}">${cara}</coords>`
    + '<pattern rotation="0"><coord x="0" y="0"/></pattern></object>\n'
    + `<object type="${TYP_TEXT}" symbol="${pocetSymbolu + 1}" h_align="1" v_align="3"><coords count="1">`
    + `${nejvyssi[0]} ${okraj - ODSTUP_POPISU};</coords><text>${xml(popis)}</text></object>\n</objects></part>\n`;

  return omap
    .replace(/<symbols count="\d+"/, `<symbols count="${pocetSymbolu + 2}"`)
    .replace('</symbols>', () => `${symboly}</symbols>`)
    .replace(/<parts count="\d+"/, `<parts count="${pocetCasti + 1}"`)
    .replace('</parts>', () => `${cast}</parts>`);
}
