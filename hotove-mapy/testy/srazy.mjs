import assert from 'node:assert/strict';
import { pokles, upravSrazy } from '../srazy.mjs';
const v = (x) => (x < 0 ? 10 : 7); // západ výš, na východ klesá o 3 m
const sever = [0, 0, 0, 50], jih = [0, 50, 0, 0]; // na sever: vpravo je východ
assert.equal(pokles(sever, v), 3); assert.equal(pokles(jih, v), -3);
const p = (body) => ({ typ: 'cara', kod: '104', body, uzavrena: false });
const { srazy, souhrn } = upravSrazy([p(sever), p(jih), p([100, 0, 100, 50]), p([0, 0, 0, 3])], v, 10000);
assert.deepEqual(srazy.map((x) => x.body), [sever, sever]);
assert.deepEqual([souhrn.otoceno, souhrn.ploche, souhrn.kratke, souhrn.metru], [1, 1, 1, 100]);
assert.equal(upravSrazy([p(jih)], null, 10000).srazy[0].body, jih);
assert.equal(upravSrazy([p(jih)], () => NaN, 10000).srazy.length, 1);
console.log('testy srazu v poradku');