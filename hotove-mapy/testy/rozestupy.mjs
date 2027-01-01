import assert from 'node:assert/strict';
import { nejmensi, rozestup, rozestupBodu } from '../rozestupy.mjs'; import { Sit } from '../kresba.mjs';
const o = { minX: -200, minY: -200, maxX: 400, maxY: 400 }; const V = (body, kod = '101', uzavrena = false) => ({ typ: 'cara', kod, body, uzavrena });
const vzd = (a, b, od = 30, po = 170) => { const t = new Sit([b]); let m = 1e9; for (let i = 0; i < a.body.length; i += 2) if (a.body[i + 1] > od && a.body[i + 1] < po) m = Math.min(m, t.nejbliz(a.body[i], a.body[i + 1], 20)?.d ?? 99); return m; };
// vrstevnice 2 m od silnice (kód 503): osy mají být 0,395 mm = 5,9 m od sebe, na své straně
const cesta = V([0, -50, 0, 250], '503'); let r = rozestup([V([2, 0, 2, 200])], [cesta], { o, max: 6.5, vzajemne: true });
assert(vzd(r.cary[0], cesta) > 5.7, vzd(r.cary[0], cesta)); assert(r.cary[0].body.every((x, i) => i % 2 || x > 0));
// kolmé křížení a vzdálená čára beze změny
const kolmo = V([-100, 50, 100, 50]); const daleko = V([60, 0, 60, 200]); r = rozestup([kolmo, daleko], [cesta], { o, max: 6.5, vzajemne: true }); assert.equal(r.cary[0], kolmo); assert.equal(r.cary[1], daleko);
// šikmé křížení: posun je plynulý, žádný zub (změna směru mezi sousedními 3m úseky do 25°)
r = rozestup([V([-20, 0, 20, 200])], [cesta], { o, max: 6.5, vzajemne: true }); { const b = r.cary[0].body; let m = 0; for (let i = 4; i < b.length; i += 2) { const a = Math.atan2(b[i + 1] - b[i - 1], b[i] - b[i - 2]) - Math.atan2(b[i - 1] - b[i - 3], b[i - 2] - b[i - 4]); m = Math.max(m, Math.abs(a)); } assert(m < 25 * Math.PI / 180, String(m * 180 / Math.PI)); }
// skála si vezme nejbližší vrstevnici, sousední ustoupí na 0,345 mm = 5,2 m
const skala = V([1, 60, 1, 120], '202'); r = rozestup([V([0, 0, 0, 200]), V([4, 0, 4, 200])], [], { o, max: 6.5, vzajemne: true, skaly: [skala] });
assert.equal(r.skaly.length, 1); assert.equal(r.souhrn.skalyNaVrstevnici, 1); assert(vzd(r.skaly[0], r.cary[0], 0, 200) < 0.1); assert(vzd(r.skaly[0], r.cary[1], 0, 200) > 4.9, vzd(r.skaly[0], r.cary[1], 0, 200));
// skála bez vrstevnice poblíž zůstane, kde byla
r = rozestup([V([50, 0, 50, 200])], [], { o, max: 6.5, vzajemne: true, skaly: [skala] }); assert.equal(r.souhrn.skalyMimo, 1); assert.equal(r.skaly[0], skala);
// potok se odsune, ale jeho konce zůstanou (navazují na další toky)
r = rozestup([V([3, 0, 3, 200], '305')], [cesta], { o, max: 6, drzKonce: true }); assert.deepEqual([r.cary[0].body[0], r.cary[0].body.at(-2)], [3, 3]); assert(vzd(r.cary[0], cesta, 40, 160) > 5.5);
// body: kříž u silnice se posune, strom bez místa se vynechá
const B = (x, kod) => ({ typ: 'bod', kod, x, y: 50 }); let q = rozestupBodu([cesta, B(4, '526')]); assert(Math.abs(q.prvky[1].x) >= 10.7, q.prvky[1].x);
q = rozestupBodu([cesta, V([16, -50, 16, 250], '503'), B(8, '418')]); assert(q.prvky.filter((p) => p.typ === 'bod').length <= 1); assert.equal(q.souhrn.tesne, 0);
// nejmenší rozměry
const pl = (kod, a, b) => ({ typ: 'plocha', kod, obrysy: [[0, 0, a, 0, a, b, 0, b]] }); q = nejmensi([pl('521', 5, 5), pl('521', 12, 12), pl('403', 10, 10), pl('403', 20, 20), V([0, 0, 5, 0, 5, 5, 0, 5, 0, 0], '101', true)]);
assert.deepEqual(q.souhrn, { budovy: 1, plochy: 1, kruhy: 1 }); assert.equal(q.prvky.length, 3); assert.equal(q.prvky[0].kod, '521.1');
console.log('testy rozestupu v poradku');