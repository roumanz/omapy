// node sprint.mjs <složka omapa>: úpravy čitelnosti sprintové mapy. Knihovna Clipper je v balíčku omapa, proto ta složka.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { nacti, pripravPlochy } from '../omap.mjs';
import { upravCitelnost } from '../sprint.mjs';

const { default: Clipper } = await import(pathToFileURL(path.resolve(process.argv[2], 'lib/esm/clipper.js')).href);
const P = pripravPlochy(Clipper);
const KODY = ['101', '301', '401', '402', '405', '408', '411', '417', '501.1', '501.5', '505.1', '515', '518', '520', '520.1', '521', '532.6', '990'];
const KONEC_PLOCHY = 18;
/** Souřadnice v mm na papíře. */
const objekt = (typ, kod, ...body) => `<object type="${typ}" symbol="${KODY.indexOf(kod)}"><coords count="${body.length}">${
  body.map(([x, y], i) => `${x * 1000} ${y * 1000}${kod !== '990' && typ === 1 && i === body.length - 1 && PLOSNE.includes(kod) ? ` ${KONEC_PLOCHY}` : ''};`).join('')}</coords></object>`;
const PLOSNE = ['301', '401', '402', '405', '408', '411', '501.5', '520', '521'];
const C = (kod, ...body) => objekt(1, kod, ...body);
const B = (kod, x, y) => objekt(0, kod, [x, y]);
const obdelnik = (kod, x1, y1, x2, y2) => C(kod, [x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]);
const mapa = (...objekty) => `<symbols>${KODY.map((k, i) => `<symbol type="1" id="${i}" code="${k}" name="x"></symbol>`).join('')}</symbols><objects count="${objekty.length}">\n${objekty.join('\n')}\n</objects>`;
const louka = obdelnik('401', -50, -50, 50, 50);
const uprav = (...objekty) => { const r = upravCitelnost(mapa(louka, ...objekty), P); return { ...r, po: nacti(r.omap).objekty }; };
const pocet = (r, kod) => r.po.filter((o) => o.kod === kod).length;

// bez vad se mapa nezmění ani o bajt
const cista = mapa(louka, obdelnik('521', 0, 0, 5, 5), B('417', 10, 10), B('990', 0, 60));
assert.equal(upravCitelnost(cista, P).omap, cista);

// smyčka vrstevnice v řece zmizí, vrstevnice přes břeh zůstane
let r = uprav(obdelnik('301', 0, 0, 20, 5), C('101', [2, 1], [8, 1], [8, 4], [2, 4], [2, 1]), C('101', [10, -5], [10, 10]), C('101', [12, 2], [18, 2], [18, 9], [12, 9], [12, 2]));
assert.equal(pocet(r, '101'), 2);

// strom na plotě se odsune na své straně, plot se nehne
r = uprav(C('518', [0, 0], [20, 0]), B('417', 10, 0.3));
const strom = r.po.find((o) => o.kod === '417').body[0];
assert(strom.y >= 850 && strom.y <= 1300, strom.y);
assert(r.omap.includes(C('518', [0, 0], [20, 0])));

// trávník v díře zpevněné plochy je volné místo, i když do okraje díry zasahují domy (díra patří dlažbě, ne domu)
const dlazba = C('501.5', [-5, -15], [25, -15], [25, 15], [-5, 15], [-5, -15])
  .replace(' 18;</coords>', ' 18;0 -10000;20000 -10000;20000 10000;0 10000;0 -10000 18;</coords>').replace('count="5"', 'count="10"');
const domy = [[0, -10], [20, -10], [20, 10], [0, 10]].map(([x, y]) => obdelnik('521', x - 1, y - 1, x + 1, y + 1));
r = uprav(dlazba, ...domy, C('518', [5, 0], [15, 0]), B('417', 10, 0.3));
assert(r.po.find((o) => o.kod === '417').body[0].y >= 850, 'strom na trávníku v díře se má odsunout');

// obrubník těsně podél plotu se vypustí jen v tom úseku
r = uprav(C('518', [0, 0], [10, 0]), C('501.1', [0, 0.3], [20, 0.3]));
const obrubnik = r.po.filter((o) => o.kod === '501.1');
assert.equal(obrubnik.length, 1);
assert(Math.min(...obrubnik[0].body.map((b) => b.x)) > 9500);

// zakázaný prostor: okraj dostane obvod, ne zelená skvrna uvnitř ani strana u neprostupné vegetace
r = uprav(obdelnik('520', 0, 0, 20, 20), obdelnik('408', 8, 8, 9, 10));
const okraj = r.po.filter((o) => o.kod === '520.1');
assert(okraj.length >= 1 && okraj.every((o) => o.body.every((b) => b.x < 100 || b.x > 19900 || b.y < 100 || b.y > 19900)));
const sDirou = `${C('520', [0, 0], [20, 0], [20, 20], [0, 20], [0, 0]).replace(' 18;</coords>', ' 18;8000 8000;9000 8000;9000 10000;8000 10000;8000 8000 18;</coords>').replace('count="5"', 'count="10"')}`;
r = uprav(sDirou);
assert(r.po.filter((o) => o.kod === '520.1').every((o) => o.body.every((b) => b.x < 7000 || b.x > 10000 || b.y < 7000 || b.y > 11000)));
r = uprav(obdelnik('520', 0, 0, 20, 20), obdelnik('411', 20, -1, 22, 21));
assert(r.po.filter((o) => o.kod === '520.1').every((o) => !o.body.some((b) => b.x > 19500 && b.y > 1000 && b.y < 19000)));

// osamocený kousek cesty zmizí, kousek ke schodům nebo k domu zůstane
assert.equal(pocet(uprav(C('505.1', [0, 0], [3, 0])), '505.1'), 0);
assert.equal(pocet(uprav(C('505.1', [0, 0], [3, 0]), C('532.6', [3.9, 0], [6, 0])), '505.1'), 1);
assert.equal(pocet(uprav(C('505.1', [0, 0], [3, 0]), obdelnik('521', 4, -2, 8, 2)), '505.1'), 1);

// malá ploška převezme symbol okolí, zakázaná nikdy
assert.equal(pocet(uprav(obdelnik('408', 0, 0, 0.5, 0.5)), '408'), 0);
assert.equal(pocet(uprav(obdelnik('520', 0, 0, 0.3, 0.3)), '520'), 1);
console.log('testy sprintu v pořádku');
