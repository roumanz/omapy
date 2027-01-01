import assert from 'node:assert/strict';
import { hranicePrivatu, pasyVPrivatu, poleUCest, sirokyPas } from '../plochy.mjs';
import { maskaPloch } from '../porost.mjs';
const o = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }; const C = (kod, ...body) => ({ typ: 'cara', kod, body }); const P = (kod, x1, y1, x2, y2) => ({ typ: 'plocha', kod, obrysy: [[x1, y1, x2, y1, x2, y2, x1, y2]] });
// cesta skrz privát má pás jen uvnitř, silnice širší; cesta po okraji a mimo nic
let r = pasyVPrivatu([P('520', 200, 200, 400, 400), C('505', 0, 300, 1000, 300)], o); assert.equal(r.pasy.length, 1); assert.equal(r.pasy[0].kod, '520.4'); assert(Math.abs(r.metru - 200) < 12, r.metru); assert(r.pasy[0].body[0] >= 196 && r.pasy[0].body.at(-2) <= 404);
assert.equal(pasyVPrivatu([P('520', 200, 200, 400, 400), C('503', 0, 300, 1000, 300)], o).pasy[0].kod, '520.5');
assert.equal(pasyVPrivatu([P('520', 200, 200, 400, 400), C('505', 0, 400, 1000, 400), C('503', 0, 600, 1000, 600)], o).pasy.length, 0);
// dva pozemky těsně po stranách cesty jsou také průchod, železnice pás nemá
assert.equal(pasyVPrivatu([P('520', 200, 200, 400, 298), P('520', 200, 302, 400, 400), C('504', 0, 300, 1000, 300)], o).pasy.length, 1);
assert.equal(pasyVPrivatu([P('520', 200, 200, 400, 400), C('509', 0, 300, 1000, 300)], o).pasy.length, 0);
// slepá cesta do privátu má pás až do konce
r = pasyVPrivatu([P('520', 200, 200, 400, 400), C('505', 0, 300, 300, 300)], o); assert.equal(r.pasy.length, 1); assert(r.pasy[0].body.at(-2) === 300);
// hranice: celý obvod, mezi sousedy ne, podél cesty a u kraje mapy ne, kolem průchodu přerušená
r = hranicePrivatu([P('520', 200, 200, 400, 400)], o); assert.equal(r.cary.length, 1); assert(r.cary[0].uzavrena); assert.equal(r.metru, 800);
r = hranicePrivatu([P('520', 200, 200, 400, 400), P('520', 400, 200, 600, 400)], o); assert(Math.abs(r.metru - 1200) < 20, r.metru); assert(r.cary.every((c) => c.body.every((v, i) => i % 2 || Math.abs(v - 400) > 1 || [200, 400].some((y) => Math.abs(c.body[i + 1] - y) < 5))));
r = hranicePrivatu([P('520', 200, 200, 400, 400), C('503', 0, 200, 1000, 200)], o); assert(Math.abs(r.metru - 590) < 12, r.metru);
r = hranicePrivatu([P('520', 200, 200, 400, 400), C('505', 0, 300, 1000, 300)], o); assert.equal(r.cary.length, 2); assert(r.cary.every((c) => c.body.every((v, i) => i % 2 === 0 || Math.abs(v - 300) > 4)));
r = hranicePrivatu([P('520', 0, 200, 400, 400)], o); assert(Math.abs(r.metru - 1000) < 12, r.metru);
r = hranicePrivatu([P('520', 200, 200, 400, 400), P('301', 400, 100, 500, 500)], o); assert(Math.abs(r.metru - 600) < 12, r.metru);
assert.equal(hranicePrivatu([], o).cary.length, 0);
// bod v rohu dvakrat: roh se nesmi zkratit
r = hranicePrivatu([{ typ: 'plocha', kod: '520', obrysy: [[200, 200, 400, 200, 400, 200, 400, 400, 400, 400, 200, 400, 200, 200]] }, C('505', 0, 300, 300, 300)], o); assert.equal(r.cary.length, 1); assert(r.cary[0].body.some((v, i) => i % 2 === 0 && v === 400 && r.cary[0].body[i + 1] === 200)); assert(r.cary[0].body.some((v, i) => i % 2 === 0 && v === 400 && r.cary[0].body[i + 1] === 400));
// pole: žlutá zůstane celá, tečky aspoň 9 m od osy silnice a dál pokračují
const pole = P('412', 100, 100, 700, 700); r = poleUCest([pole, C('503', 0, 400, 1000, 400)], o); assert.deepEqual(r.prvky[0].obrysy, pole.obrysy); assert.equal(r.prvky[0].kod, '401');
const m = { minX: 0, maxY: 1000, sirka: 500, vyska: 500 }; const t = maskaPloch(r.prvky.filter((p) => p.kod === '412.1').map((p) => p.obrysy), m); const je = (x, y) => t[Math.floor((1000 - y) / 2) * 500 + Math.floor(x / 2)] === 1;
assert.equal(r.souhrn.ploch, 2); for (const y of [389, 411]) assert(!je(300, y)); for (const y of [383, 417, 300, 600]) assert(je(300, y), `${y}`);
// pole těsně přiléhající k cestě, úzký pruh mezi cestami bez teček, pole bez cest beze ztráty
assert(r.prvky.every((p) => p.kod !== '412')); r = poleUCest([P('412', 100, 100, 700, 130), C('503', 0, 100, 1000, 100), C('503', 0, 130, 1000, 130)], o); assert.equal(r.souhrn.ploch, 0); assert.equal(r.prvky[0].kod, '401');
r = poleUCest([pole], o); assert.equal(r.souhrn.ploch, 1);
assert.match(sirokyPas('<symbol type="2" id="144" code="520.4" name="x"><description>y</description><line_symbol line_width="825"/></symbol>'), /id="\{id\}" code="520\.5".*line_width="975"/); assert.match(sirokyPas('<symbol type="2" id="144" code="520.4" name="x"><description>y</description><line_symbol line_width="550"/></symbol>'), / line_width="650"/); assert.throws(() => sirokyPas('<symbols/>'));
console.log('testy ploch v poradku');
