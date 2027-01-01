import assert from 'node:assert/strict';
import { bezKratkychCest, bezSoubehuVedeni, bezVrstevnicVeVode, pruchody, spadovky } from '../klic.mjs';
const o = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }; const C = (kod, ...body) => ({ typ: 'cara', kod, body });
// spádovka jen v prohlubni a dovnitř, při obou směrech kreslení
const kruh = (s) => ({ kod: '101', uzavrena: true, body: Array.from({ length: 37 }, (_, i) => [500 + 20 * Math.cos(s * i * Math.PI / 18), 500 + 20 * Math.sin(s * i * Math.PI / 18)]).flat() });
for (const s of [1, -1]) { const d = spadovky([kruh(s)], (x, y) => Math.hypot(x - 500, y - 500)); assert.equal(d.length, 1); assert(d[0].smer[0] * (500 - d[0].x) + d[0].smer[1] * (500 - d[0].y) > 19); assert.equal(spadovky([kruh(s)], (x, y) => -Math.hypot(x - 500, y - 500)).length, 0); }
assert.equal(spadovky([{ ...kruh(1), kod: '103' }], (x, y) => Math.hypot(x - 500, y - 500))[0].kod, '103.1');
// osamocená krátká pěšina pryč; napojená, dlouhá a useknutá okrajem zůstane
const c = [C('505', 100, 100, 140, 100), C('503', 300, 0, 300, 900), C('505', 300, 500, 330, 500), C('505', 500, 100, 600, 100), C('505', 970, 800, 1000, 800), C('506', 700, 700, 715, 700), C('506', 715, 700, 740, 700)];
let r = bezKratkychCest(c, o); assert.equal(r.vynechano, 1); assert(!r.prvky.includes(c[0]));
// vedení podél cesty se přeruší, křížení ne; průsek pod vedením zmizí
r = bezSoubehuVedeni([C('504', 0, 100, 1000, 100), C('510', 200, 0, 300, 102, 600, 102, 700, 300)]); let v = r.prvky.filter((p) => p.kod === '510'); assert.equal(v.length, 2); assert.equal(r.souhrn.vedeni, 1);
const kriz = C('510', 500, 0, 500, 300); assert(bezSoubehuVedeni([C('504', 0, 100, 1000, 100), kriz]).prvky.includes(kriz));
r = bezSoubehuVedeni([C('508', 0, 300, 400, 300), C('510', 0, 302, 400, 302)]); assert.equal(r.prvky.filter((p) => p.kod === '508').length, 0); assert.equal(r.prvky.filter((p) => p.kod === '510').length, 1);
// budovy: menší se odsune na 6 m, blok zůstane, v zahradě se nic nemění
const B = (x, y, a) => ({ typ: 'plocha', kod: '521', obrysy: [[x, y, x + a, y, x + a, y + a, x, y + a]] });
r = pruchody([B(100, 100, 20), B(123, 104, 10)], o); assert.equal(r.souhrn.posunuto, 1); assert(Math.abs(r.prvky[1].obrysy[0][0] - 126) < 0.01); assert.equal(r.prvky[0].obrysy[0][0], 100); assert.equal(r.souhrn.tesne, 0);
r = pruchody([B(100, 100, 20), B(120, 104, 10)], o); assert.equal(r.souhrn.posunuto, 0);
r = pruchody([B(100, 100, 20), B(123, 104, 10), { typ: 'plocha', kod: '520', obrysy: [[50, 50, 200, 50, 200, 200, 50, 200]] }], o); assert.equal(r.souhrn.posunuto, 0);
// vrstevnice v rybniku pryc, kolem nej a mimo zustane
const rybnik = (a) => [{ typ: 'plocha', kod: '301', obrysy: [[500 - a, 500 - a, 500 + a, 500 - a, 500 + a, 500 + a, 500 - a, 500 + a]] }];
assert.equal(bezVrstevnicVeVode([kruh(1)], rybnik(40), o).length, 0); assert.equal(bezVrstevnicVeVode([kruh(1)], rybnik(10), o).length, 1); assert.equal(bezVrstevnicVeVode([kruh(1)], [], o).length, 1);
console.log('testy klice v poradku');