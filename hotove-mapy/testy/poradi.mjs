import assert from 'node:assert/strict';
import { vyberNaRadu } from '../poradi.mjs';

const e = (id, kdy, behu = 1, mapa = id) => ({ id, do: kdy, behu, mapa });
const vyber = (cekaji, hotove, maxBehu = 12) => vyberNaRadu(cekaji, {
  maMapu: (x) => hotove.includes(x.id), klic: (x) => x.mapa, pocetBehu: (x) => x.behu, maxBehu,
}).map((x) => x.id);

// chybějící mají přednost i před bližším závodem, uvnitř skupin rozhoduje datum
const vse = [e(1, '2027-04-17'), e(2, '2027-09-04'), e(3, '2027-05-08'), e(4, '2027-07-06')];
assert.deepEqual(vyber(vse, [1, 3]), [4, 2, 1, 3]);
assert.deepEqual(vyber(vse, [1, 2, 3, 4]), [1, 3, 4, 2]);
assert.deepEqual(vse.map((x) => x.id), [1, 2, 3, 4]); // vstup se nemění
// co se nevejde, počká, menší mapa za ním místo využije
assert.deepEqual(vyber([e(1, '2027-04-01', 2), e(2, '2027-05-01', 2), e(3, '2027-06-01', 1)], [], 3), [1, 3]);
// jediná velká mapa se udělá i přes limit, jinak by nevznikla nikdy
assert.deepEqual(vyber([e(1, '2027-04-01', 20), e(2, '2027-05-01')], []), [1]);
// druhý den stejného závodu se počítá jednou, i když už mapu má
assert.deepEqual(vyber([e(1, '2027-04-01', 12, 'a'), e(2, '2027-04-02', 12, 'a'), e(3, '2027-03-01')], [2, 3]), [1, 2]);
assert.deepEqual(vyber([], []), []);
console.log('testy pořadí v pořádku');
