/**
 * Překreslí mapu v obrázku ze Sprintovky podle upraveného .omap. Název, měřítko a zdroje v okraji zůstanou.
 * Poloha odpovídá js/sprintovka/obrazek.js v balíčku omapa: neupravená mapa dá stejný obrázek, jen s posunem do půl pixelu (rohy jsou zaokrouhlené).
 */
const OKRAJ = 8000; // tisíciny mm; bílý okraj obrázku kolem mapy

/** Převod S-JTSK → souřadnice mapy v tisícinách mm podle georeference zapsané v .omap. */
export function doMapy(omap) {
  const georef = /<georeferencing[\s\S]*?<\/georeferencing>/.exec(omap)[0];
  const cislo = (vzor) => {
    const hodnota = Number(vzor.exec(georef)?.[1] ?? NaN);
    if (!Number.isFinite(hodnota)) throw new Error(`v georeferenci mapy chybí ${vzor.source}`);
    return hodnota;
  };
  const [refX, refY] = [cislo(/<ref_point x="([^"]+)"/), cislo(/<ref_point [^>]*y="([^"]+)"/)];
  const uhel = (cislo(/ grivation="([^"]+)"/) * Math.PI) / 180;
  const s = (cislo(/ grid_scale_factor="([^"]+)"/) * cislo(/ scale="([^"]+)"/)) / 1e6;
  return (x, y) => {
    const [dx, dy] = [x - refX, y - refY];
    return [Math.round((dx * Math.cos(uhel) - dy * Math.sin(uhel)) / s), Math.round(-(dx * Math.sin(uhel) + dy * Math.cos(uhel)) / s)];
  };
}

/**
 * @param {ImageBitmap} plny obrázek ze Sprintovky
 * @param {{ rohy: string, mapaPx: object, dpi: number }} obrazek jeho popis z výsledku příkazu omapa
 * @param {string} omap upravená mapa
 * @returns {OffscreenCanvas}
 */
export function prekresli(plny, { rohy, mapaPx, dpi }, omap, { doSJTSK, pripravKresbu, vykresliMapu }) {
  const naMapu = doMapy(omap);
  const body = rohy.split(';').map((r) => naMapu(...doSJTSK(...r.split(',').map(Number))));
  const [xs, ys] = [body.map((b) => b[0]), body.map((b) => b[1])];
  const vyrez = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  const k = dpi / 25400; // pixelů na tisícinu mm
  if (Math.abs((vyrez.x1 - vyrez.x0) * k - mapaPx.sirka) > 3 || Math.abs((vyrez.y1 - vyrez.y0) * k - mapaPx.vyska) > 3) {
    throw new Error('rozměr mapy nesedí s obrázkem');
  }
  const platno = new OffscreenCanvas(plny.width, plny.height);
  const c = platno.getContext('2d');
  c.drawImage(plny, 0, 0);
  c.save();
  c.beginPath();
  c.rect(mapaPx.x, mapaPx.y, mapaPx.sirka, mapaPx.vyska);
  c.clip();
  c.fillStyle = '#ffffff';
  c.fillRect(mapaPx.x, mapaPx.y, mapaPx.sirka, mapaPx.vyska);
  vykresliMapu(c, pripravKresbu(omap, vyrez), { x0: vyrez.x0 - OKRAJ, y0: vyrez.y0 - OKRAJ, k });
  c.restore();
  return platno;
}
