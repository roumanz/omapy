import assert from 'node:assert/strict';
import { maleTvary } from '../tvary.mjs'; import { uvolniHnedeBody } from '../rozestupy.mjs';
const o = { minX: 0, minY: 0, maxX: 400, maxY: 400 }; const beh = (vyska, v = {}) => maleTvary({ mapa: [], srazy: [], vrstevnice: [], vyska, o, ...v });
const kopec = (x, y, h, r) => (X, Y) => h * Math.max(0, 1 - Math.hypot(X - x, Y - y) / r); const svah = (X) => 300 - 0.1 * X;
// malá kupka je bod, velká kroužek, nízká nic
let t = beh((X, Y) => svah(X) + kopec(200, 200, 4, 8)(X, Y)); assert.equal(t.souhrn.kupky, 1, JSON.stringify(t.souhrn)); assert(Math.hypot(t.body[0].x - 200, t.body[0].y - 200) < 4); assert.equal(t.body[0].kod, '109');
// kopec nad 600 m2 už ukážou vrstevnice, jeho plochý vršek jen pomocná
assert.deepEqual(beh((X, Y) => svah(X) + kopec(200, 200, 4, 22)(X, Y)).krouzky.map((k) => k.kod), ['103']); assert.equal(beh((X, Y) => svah(X) + kopec(200, 200, 3, 40)(X, Y)).krouzky.length, 0);
t = beh((X, Y) => 300 - 0.03 * X + Math.min(2.5, kopec(200, 200, 5, 14)(X, Y))); assert.equal(t.souhrn.kupkyKrouzkem, 1, JSON.stringify(t.souhrn)); assert(t.krouzky[0].uzavrena); assert.equal(t.krouzky[0].kod, '101'); assert.deepEqual(t.krouzky[0].body.slice(0, 2), t.krouzky[0].body.slice(-2));
assert.equal(beh((X, Y) => svah(X) + kopec(200, 200, 1.2, 12)(X, Y)).body.length, 0);
// plochá kupka: velká pomocnou vrstevnicí, malá značkou až od 1 m, do 0,7 m nic
t = beh((X, Y) => 300 - 0.01 * X + Math.min(1.2, kopec(200, 200, 2.4, 16)(X, Y))); assert.equal(t.souhrn.kupkyPomocnou, 1, JSON.stringify(t.souhrn)); assert.equal(t.krouzky[0].kod, '103'); assert.equal(t.body.length, 0);
assert.equal(beh((X, Y) => 300 - 0.01 * X + Math.min(0.6, kopec(200, 200, 1.2, 16)(X, Y))).krouzky.length, 0);
// prohlubeň a jáma se strmými stěnami
t = beh((X, Y) => svah(X) - kopec(200, 200, 4, 9)(X, Y)); assert.equal(t.souhrn.prohlubne, 1, JSON.stringify(t.souhrn));
assert.equal(beh((X, Y) => svah(X) - kopec(200, 200, 1.5, 9)(X, Y)).body.length, 0);
t = beh((X, Y) => svah(X) - kopec(200, 200, 8, 8)(X, Y)); assert.equal(t.souhrn.jamy, 1, JSON.stringify(t.souhrn));
assert.equal(beh((X, Y) => svah(X) - kopec(200, 200, 8, 8)(X, Y), { jamy: [{ x: 205, y: 200 }] }).body.length, 0);
// u cesty, v zahradě a uvnitř malé vrstevnice se nic nepřidá
const kupka = (X, Y) => svah(X) + kopec(200, 200, 4, 8)(X, Y); const cesta = { typ: 'cara', kod: '505', body: [205, 0, 205, 400] }; const ctverec = [180, 180, 220, 180, 220, 220, 180, 220];
assert.equal(beh(kupka, { mapa: [cesta] }).body.length, 0); assert.equal(beh(kupka, { mapa: [{ typ: 'plocha', kod: '520', obrysy: [ctverec] }] }).body.length, 0);
assert.equal(beh(kupka, { vrstevnice: [{ kod: '101', uzavrena: true, body: [...ctverec, 180, 180] }] }).body.length, 0);
// rýha 2 m hluboká ve svahu ano, dno strmého údolí ne, rýha s potokem ne
const ryha = (X, Y) => 300 - 0.15 * Y - 2 * Math.max(0, 1 - Math.abs(X - 200) / 4); t = beh(ryha); assert.equal(t.souhrn.ryhy, 1, JSON.stringify(t.souhrn)); assert(t.souhrn.metruRyh > 250); assert(t.ryhy[0].body.every((v, i) => i % 2 || Math.abs(v - 200) < 4));
assert.equal(beh((X, Y) => 300 - 0.15 * Y + 0.6 * Math.abs(X - 200)).souhrn.ryhy, 0); assert.equal(beh(ryha, { mapa: [{ typ: 'cara', kod: '305', body: [201, 0, 201, 400] }] }).souhrn.ryhy, 0);
assert.deepEqual(beh(null).body, []);
// vrstevnice se kupky nedotkne
const u = uvolniHnedeBody([{ typ: 'bod', kod: '109', x: 50, y: 1 }, { typ: 'cara', kod: '101', body: [0, 0, 100, 0], uzavrena: false }]); assert.equal(u.preruseno, 1); assert.equal(u.prvky.length, 3);
console.log('testy tvaru v poradku');