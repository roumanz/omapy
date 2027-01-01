import assert from 'node:assert/strict';
import { odsunSrazy, prerusVrstevnice, podelCary, poSvahu, delka, Sit } from '../kresba.mjs';
const S = (body) => ({ typ: 'cara', kod: '104', body });
const C = (body) => [{ kod: '503', body }];
const vzd = (r, c) => { const t = new Sit(c); let m = 1e9; for (const s of r) for (let i = 0; i < s.body.length; i += 2) m = Math.min(m, t.nejbliz(s.body[i], s.body[i + 1], 20)?.d ?? 99); return m; };
// sráz na sever v x=4, silnice x=0 vlevo: stačí čára, odsune se na východ asi na 6 m
let c = C([0, -50, 0, 150]), r = odsunSrazy([S([4, 0, 4, 100])], c);
assert(Math.abs(vzd(r.srazy, c) - 6.75) < 0.2); assert(r.srazy[0].body[0] > 4); assert.equal(r.srazy.length, 1);
// stejný sráz na jih: silnice je na straně zoubků, potřebuje víc místa
r = odsunSrazy([S([4, 100, 4, 0])], c); assert(Math.abs(vzd(r.srazy, c) - 12.75) < 0.2); assert(r.srazy[0].body[0] > 4);
// daleko od cesty se nic nemění
r = odsunSrazy([S([40, 0, 40, 100])], c); assert.deepEqual([r.souhrn.posunuto, r.souhrn.preruseno], [0, 0]);
// křížení: dva kusy
r = odsunSrazy([S([-50, 50, 50, 50])], c); assert.equal(r.srazy.length, 2); assert(vzd(r.srazy, c) > 4);
// vrstevnice kolmo přes sráz: mezera větší na straně zoubků (sráz na sever, zoubky na východ)
const V = (body, uzavrena = false) => ({ kod: '101', body, uzavrena });
let v = prerusVrstevnice([V([-50, 50, 50, 50])], [S([0, 0, 0, 100])]).vrstevnice; assert.equal(v.length, 2);
const xs = v.flatMap((q) => q.body.filter((_, i) => !(i % 2))); const [l, p] = [Math.max(...xs.filter((x) => x < 0)), Math.min(...xs.filter((x) => x > 0))];
assert(l <= -4 && l > -7 && p >= 10 && p < 13, `${l} ${p}`);
// souběžná pod zoubky zmizí, vzdálená zůstane beze změny
const daleko = V([30, 0, 30, 100]); v = prerusVrstevnice([V([5, 2, 5, 98]), daleko], [S([0, 0, 0, 100])]).vrstevnice; assert.equal(v.length, 1); assert.equal(v[0], daleko);
// kruh přerušený jednou je jeden kus bez švu, který neleží v místě řezu
const kruh = Array.from({ length: 73 }, (_, i) => [60 * Math.cos(i * Math.PI / 36), 60 * Math.sin(i * Math.PI / 36)]).flat();
v = prerusVrstevnice([V(kruh, true)], [S([-60, -15, -60, 15])]).vrstevnice; assert.equal(v.length, 1); assert(!v[0].uzavrena); assert(delka(v[0].body) > 320 && delka(v[0].body) < 360, delka(v[0].body));
assert.deepEqual(podelCary([0, 0, 100, 0], 25).map((q) => q[0]), [12.5, 37.5, 62.5, 87.5]);
assert.deepEqual(poSvahu(0, 0, (x) => -x).map(Math.round), [1, 0]); assert.equal(poSvahu(0, 0, () => 5), null);
// dva srázy 6 m od sebe: delší zůstane, kratší se odsune tak, aby zoubky delšího měly mezeru
r = odsunSrazy([S([0, 0, 0, 120]), S([6, 20, 6, 90])], []); assert.equal(r.srazy.length, 2); assert.deepEqual(r.srazy[0].body.slice(0, 2), [0, 0]); assert(Math.abs(vzd([r.srazy[1]], [{ kod: '104', body: [0, -50, 0, 200] }]) - 12) < 0.3);
// sráz u cesty zoubky neztratí, ani když je z druhé strany potok
r = odsunSrazy([S([6, 0, 6, 100])], [...C([0, -50, 0, 150]), { kod: '305', body: [14, -50, 14, 150] }]); assert(r.srazy.every((q) => q.kod === '104'));
console.log('testy kresby v poradku');