import assert from 'node:assert/strict';
import { jeVyska, plochyPorostu, porostVLese, rozdelPorost, snizMladyLes } from '../porost.mjs';
const m = { minX: 0, maxY: 400, sirka: 200, vyska: 200 }; const N = m.sirka * m.vyska; const les = new Uint8Array(N).fill(1);
const mapa = (f) => Float32Array.from({ length: N }, (_, i) => f(i % 200, Math.floor(i / 200))); const uvnitr = (x, y, a = 60, b = 140) => x >= a && x < b && y >= a && y < b;
const uprostred = (t) => t[100 * 200 + 100]; const ma = (t, c) => t.includes(c);
// výška v ploše 160 × 160 m uprostřed vysokého lesa
const vLese = (h) => rozdelPorost(mapa((x, y) => (uvnitr(x, y) ? h : 25)), les, m);
assert.equal(uprostred(vLese(0.5)), 1); assert.equal(uprostred(vLese(4)), 2); assert.equal(uprostred(vLese(7)), 2); assert.equal(uprostred(vLese(9)), 3); assert.equal(uprostred(vLese(11)), 0); assert.equal(uprostred(vLese(25)), 0);
// rozvolněný porost se střídá od země po 14 m: průměr 7 m, ale zelená to není
assert.equal(ma(rozdelPorost(mapa((x, y) => (uvnitr(x, y) ? ((x >> 1) + (y >> 1)) % 2 * 14 : 25)), les, m), 2), false);
// přechod paseky do lesa nesmí udělat zelený lem a úzký pruh zmizí
const lem = vLese(0.5); assert.equal(ma(lem, 2) || ma(lem, 3), false); assert.equal(rozdelPorost(mapa((x) => (x >= 100 && x < 106 ? 5 : 25)), les, m).some(Boolean), false);
// mimo les nic
assert.equal(rozdelPorost(mapa(() => 5), new Uint8Array(N), m).some(Boolean), false);
// malý vyšší kousek uvnitř mlází se připojí k němu, velký zůstane světlejší
const kus = (a) => rozdelPorost(mapa((x, y) => (uvnitr(x, y, 100 - a, 100 + a) ? 9.5 : uvnitr(x, y, 20, 180) ? 6 : 25)), les, m);
assert.equal(ma(kus(5), 3), false); assert.equal(uprostred(kus(5)), 2); assert.equal(uprostred(kus(30)), 3);
const p = plochyPorostu(kus(30), m); assert.deepEqual([...new Set(p.map((x) => x.kod))].sort(), ['406', '408']); assert(p.find((x) => x.kod === '408').obrysy.length === 2); // světlejší plocha je v tmavší vyříznutá
// les 14 m: zelený, jen když před lety měl pod 4 m; starý, vyšší a rozvolněný zůstane bílý
const mlady = (dnes, driv, f = (h) => h) => uprostred(rozdelPorost(snizMladyLes(mapa((x, y) => (uvnitr(x, y) ? f(dnes, x, y) : 25)), mapa((x, y) => (uvnitr(x, y) ? driv : 20)), m), les, m));
assert.equal(mlady(14, 3), 3); assert.equal(mlady(14, 10), 0); assert.equal(mlady(14, 5), 0); assert.equal(mlady(20, 3), 0); assert.equal(mlady(14, NaN), 0); assert.equal(mlady(13, 3, (h, x, y) => (((x >> 1) + (y >> 1)) % 2 ? h + 6 : h - 6)), 0);
assert.equal(mlady(5, 3), 2); assert.equal(mlady(0.5, 3), 1);
// nesmyslná čísla za státní hranicí nesmí změnit porost jinde; bez DMP 1G mapa vznikne
assert(jeVyska(115) && jeVyska(1603)); assert(![NaN, -9999, 0, 3.4e38, -3.4e38, 1e6, Infinity].some(jeVyska));
const obrys = [[[0, 0, 400, 0, 400, 360, 0, 360]]];
const rastr = (vyska, smeti) => ({ sirka: 200, vyska: 200, hodnoty: mapa((x, y) => (y < 10 && smeti ? (x % 2 ? 3e30 : -9999) : vyska(x, y))) });
const ziskej = (smeti, stary = 303) => porostVLese({ minX: 0, minY: 0, maxX: 400, maxY: 400 }, obrys, [], {
  stahni: async (a) => { if (/dmp1g/.test(a) && !stary) throw new Error('mimo provoz'); return a; },
  nactiTiff: (a) => rastr(/dmr5g/.test(a) ? () => 300 : /dmp1g/.test(a) ? () => stary : (x, y) => (uvnitr(x, y) ? 314 : 325), smeti),
});
const cisty = await ziskej(false); assert.deepEqual(cisty.map((x) => x.kod), ['406']); assert.deepEqual(await ziskej(true), cisty); assert.deepEqual(await ziskej(false, 0), []);
console.log('testy porostu v poradku');