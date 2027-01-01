import assert from 'node:assert/strict';
import { skalniHrany } from '../skaly.mjs'; import { jamy, upravSrazy } from '../srazy.mjs'; import { doplnky, natoc, pripravNatoceni } from '../doplnky.mjs';
const o = { minX: 0, minY: 0, maxX: 200, maxY: 200 }; const q = (x1, y1, x2, y2) => [[x1, y1, x1, y2, x2, y2, x2, y1, x1, y1]];
const vy = (x) => 100 - Math.max(0, Math.min(8, (x - 100) * 2)); // stěna 8 m na 4 m šířky, klesá na východ
const h = skalniHrany([q(50, 50, 150, 150)], vy, o); assert.equal(h.length, 1); const b = upravSrazy(h, vy, 10000).srazy[0].body;
assert(b.every((v, i) => i % 2 || Math.abs(v - 102) < 1)); assert(Math.abs(Math.abs(b[1] - b.at(-1)) - 100) < 6); assert(b.at(-1) > b[1], 'na sever, zoubky na východ');
assert.equal(skalniHrany([q(10, 10, 60, 60)], vy, o).length, 0); // mimo stěnu nic
const kruh = (sm) => Array.from({ length: 13 }, (_, i) => [50 + 10 * Math.cos(sm * i * Math.PI / 6), 50 + 10 * Math.sin(sm * i * Math.PI / 6)]).flat();
assert.equal(jamy([{ body: kruh(-1) }]).jamy.length, 1); assert.equal(jamy([{ body: kruh(1) }]).srazy.length, 1); assert.equal(jamy([{ body: [0, 0, 0, 30] }]).srazy.length, 1);
// stromy: jen v otevřeném terénu a dál od cesty, lávka napříč tokem, pramen po svahu
const mapa = [{ typ: 'cara', kod: '503', body: [0, 20, 200, 20] }, { typ: 'cara', kod: '305', body: [0, 180, 200, 180] }];
const d = doplnky([{ typ: 'cara', kod: 'stromoradi', body: [0, 100, 200, 100] }, { typ: 'cara', kod: 'stromoradi', body: [0, 23, 200, 23] }, { typ: 'bod', kod: 'lavka', x: 50, y: 181 }, { typ: 'bod', kod: 'pramen', x: 150, y: 150 }], { mapa, les: [q(100, 50, 200, 150)], srazy: [], vyska: (x) => 100 - x, o });
assert.equal(d.souhrn.stromoradi, 3, JSON.stringify(d.souhrn)); assert(d.prvky.filter((p) => p.kod === '418').every((p) => p.x < 100 && p.y === 100));
const g = pripravNatoceni(d.prvky, { doMapy: (x, y) => [x * 100, -y * 100] }); const r = (k) => Number(g.find((p) => p.kod === k).tagy.natoceni);
assert(Math.abs(Math.sin(r('512.2'))) < 1e-3); assert(Math.abs(r('312') + Math.PI / 2) < 1e-3, 'na východ = -90°');
assert.equal(natoc('<object type="0" symbol="1" rotation="0"><tags><t k="natoceni">-1.5708</t></tags><coords'), '<object type="0" symbol="1" rotation="-1.5708"><coords');
console.log('testy skal a doplnku v poradku');