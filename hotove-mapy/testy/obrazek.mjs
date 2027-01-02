// node obrazek.mjs <složka omapa>: poloha mapy překreslené do obrázku. Plátno a převod souřadnic jsou v balíčku omapa, proto ta složka.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { doMapy, prekresli } from '../obrazek.mjs';

const zOmapy = (cesta) => import(pathToFileURL(path.join(path.resolve(process.argv[2]), cesta)).href);
const { nactiKnihovny } = await zOmapy('prikaz/prostredi.mjs');
nactiKnihovny();
const { doSJTSK, doWGS84 } = await zOmapy('js/oblast/prevod.js');

const o = { minX: -786600, minY: -976900, maxX: -786200, maxY: -976500 };
const g = { refX: -786000, refY: -977000, faktor: 0.999924, grivace: 13.48 };
const omap = `<georeferencing scale="4000" grid_scale_factor="${g.faktor}" auxiliary_scale_factor="1" declination="5.08" grivation="${g.grivace}"><ref_point x="${g.refX}" y="${g.refY}"/></georeferencing>`;

// počátek je v referenčním bodě a 1 km vyjde v měřítku 1 : 4 000 na 250 mm
const naMapu = doMapy(omap);
assert.deepEqual(naMapu(g.refX, g.refY).map(Math.abs), [0, 0]);
assert(Math.abs(Math.hypot(...naMapu(g.refX + 1000, g.refY)) - 250_019) < 2);
assert.throws(() => doMapy('<georeferencing scale="4000"></georeferencing>'), /chybí/);

// kresba přijde přesně do místa mapy a okraj s popisky zůstane
const k = 300 / 25400;
const meze = [[o.minX, o.minY], [o.maxX, o.minY], [o.maxX, o.maxY], [o.minX, o.maxY]].map((b) => naMapu(...b));
const [x0, y0, x1, y1] = [Math.min(...meze.map((b) => b[0])), Math.min(...meze.map((b) => b[1])), Math.max(...meze.map((b) => b[0])), Math.max(...meze.map((b) => b[1]))];
const zpet = (x, y) => { // souřadnice mapy → WGS 84
  const [s, u] = [(g.faktor * 4000) / 1e6, (g.grivace * Math.PI) / 180];
  return doWGS84(g.refX + x * s * Math.cos(u) - y * s * Math.sin(u), g.refY - x * s * Math.sin(u) - y * s * Math.cos(u));
};
assert(naMapu(...doSJTSK(...zpet(x0, y0))).every((c, i) => Math.abs(c - [x0, y0][i]) <= 2), 'převod tam a zpět');
const rohy = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((b) => zpet(...b).map((c) => c.toFixed(6)).join(',')).join(';');
const mapaPx = { x: 94, y: 94, sirka: Math.round((x1 - x0) * k), vyska: Math.round((y1 - y0) * k) };
const plny = new OffscreenCanvas(mapaPx.sirka + 188, mapaPx.vyska + 188);
const p = plny.getContext('2d');
p.fillStyle = '#ff0000';
p.fillRect(0, 0, plny.width, plny.height);
const poloha = {};
const kresleni = {
  doSJTSK,
  pripravKresbu: (text, vyrez) => vyrez,
  vykresliMapu: (c, vyrez, kam) => { Object.assign(poloha, kam, { vyrez }); c.fillStyle = '#0000ff'; c.fillRect(0, 0, plny.width, plny.height); },
};
const vysledek = prekresli(plny, { rohy, mapaPx, dpi: 300 }, omap, kresleni);
const barva = (x, y) => [...vysledek.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
assert.deepEqual([barva(50, 50), barva(93, 200), barva(95, 95)], [[255, 0, 0], [255, 0, 0], [0, 0, 255]]);
assert(Math.abs(poloha.x0 - (x0 - 8000)) <= 40 && Math.abs(poloha.y0 - (y0 - 8000)) <= 40, 'posun nejvýš 0,04 mm');
assert.throws(() => prekresli(plny, { rohy, mapaPx: { ...mapaPx, sirka: 900 }, dpi: 300 }, omap, kresleni), /nesedí/);
console.log('testy obrázku v pořádku');
