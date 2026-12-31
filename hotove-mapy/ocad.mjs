/**
 * Úpravy souboru z převodníku omapa.cz: formát OCAD 2018 a nadmořská výška u vrstevnic.
 * Hlavička: u16 na 4 verze, 6 a 7 podverze, u32 na 8 rejstřík symbolů, 12 objektů, 32 řetězců.
 */
const BLOK = 256; // položek v bloku rejstříku, před nimi je adresa dalšího bloku
const JEDNOTKA_VYSKY = 256_000; // OCAD ukládá výšku objektu v 1/256 mm
const VRSTEVNICE = [101, 102]; // ISSprOM: základní a zdůrazněná
const POMOCNE = [1, 2]; // symboly v souboru vrstevnice_pomocne
const BUNKA = 10; // m, mřížka pro hledání nejbližší vrstevnice
const DOSAH = 3; // buněk na každou stranu
const MAX_BODU = 80; // z jedné vrstevnice

const pohled = (data) => new DataView(data.buffer, data.byteOffset, data.byteLength);

function* rejstrik(dv, hlavicka, velikost) {
  for (let blok = dv.getUint32(hlavicka, true); blok; blok = dv.getUint32(blok, true)) {
    for (let i = 0; i < BLOK; i++) yield blok + 4 + i * velikost;
  }
}

/**
 * Objekty mají v OCADu 12 a 2018 stejnou stavbu, liší se číslo verze.
 * @param {Uint8Array} ocd – soubor OCAD 12
 * @returns {Uint8Array} kopie ve formátu OCAD 2018
 */
export function naOcad2018(ocd) {
  const vysledek = Uint8Array.from(ocd);
  const dv = pohled(vysledek);
  if (dv.getUint16(0, true) !== 0x0cad || dv.getUint16(4, true) !== 12) throw new Error('Převodník nevrátil soubor OCAD 12.');
  dv.setUint16(4, 2018, true);
  vysledek.set([8, 7], 6); // podverze, kterou zapisuje OCAD 2018
  return vysledek;
}

/** Převod souřadnic OCADu (setiny mm na papíře) do S-JTSK podle řetězce 1039. */
function georeference(ocd, dv) {
  for (const p of rejstrik(dv, 32, 16)) {
    if (!dv.getUint32(p, true) || dv.getInt32(p + 8, true) !== 1039) continue;
    const zacatek = dv.getUint32(p, true);
    const text = new TextDecoder().decode(ocd.subarray(zacatek, zacatek + dv.getUint32(p + 4, true)));
    const [m, x, y, a] = ['m', 'x', 'y', 'a'].map((k) => Number(text.match(new RegExp(`\t${k}(-?[\\d.]+)`))?.[1]));
    if (![m, x, y, a].every(Number.isFinite)) break;
    const [k, cos, sin] = [m / 100_000, Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
    return (bx, by) => [x + (bx * cos + by * sin) * k, y + (by * cos - bx * sin) * k];
  }
  throw new Error('V souboru pro OCAD chybí umístění.');
}

/**
 * Přečte čáry shapefilu s výškami (jedna část na čáru, výška v prvním sloupci tabulky).
 * @returns {{mrizka: Map<string, number[][]>, vysky: number[]}} úsečky podle místa a výšky čar v pořadí souboru
 */
export function nactiVysky(shp, dbf) {
  const [s, d] = [pohled(shp), pohled(dbf)];
  const [hlavicka, zaznam, sloupec] = [d.getUint16(8, true), d.getUint16(10, true), dbf[48]];
  const mrizka = new Map();
  const vysky = [];
  let cara = 0;
  for (let p = 100; p < shp.length; p += 8 + s.getInt32(p + 4, false) * 2, cara++) {
    const od = hlavicka + cara * zaznam + 1;
    const vyska = Number(new TextDecoder().decode(dbf.subarray(od, od + sloupec)));
    if (!Number.isFinite(vyska)) throw new Error('Vrstevnice ze Stahovače nemají výšku.');
    vysky.push(vyska);
    const pocet = s.getInt32(p + 48, true);
    const bod = (i) => [s.getFloat64(p + 56 + i * 16, true), s.getFloat64(p + 64 + i * 16, true)];
    for (let i = 1; i < pocet; i++) {
      const [a, b] = [bod(i - 1), bod(i)];
      const usecka = [...a, ...b, vyska];
      const [x1, x2] = [a[0], b[0]].map((v) => Math.floor(v / BUNKA)).sort((q, r) => q - r);
      const [y1, y2] = [a[1], b[1]].map((v) => Math.floor(v / BUNKA)).sort((q, r) => q - r);
      for (let x = x1; x <= x2; x++) {
        for (let y = y1; y <= y2; y++) {
          const klic = `${x},${y}`;
          if (mrizka.has(klic)) mrizka.get(klic).push(usecka); else mrizka.set(klic, [usecka]);
        }
      }
    }
  }
  return { mrizka, vysky };
}

/** Výška nejbližší přesné vrstevnice, nebo null. */
function vyskaVBode(mrizka, x, y) {
  const [bx, by] = [Math.floor(x / BUNKA), Math.floor(y / BUNKA)];
  let [nejbliz, vyska] = [Infinity, null];
  for (let okruh = 0; okruh <= DOSAH && nejbliz > ((okruh - 1) * BUNKA) ** 2; okruh++) {
    for (let i = -okruh; i <= okruh; i++) {
      for (let j = -okruh; j <= okruh; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== okruh) continue;
        for (const [x1, y1, x2, y2, v] of mrizka.get(`${bx + i},${by + j}`) || []) {
          const [dx, dy] = [x2 - x1, y2 - y1];
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
          const vzdalenost = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2;
          if (vzdalenost < nejbliz) [nejbliz, vyska] = [vzdalenost, v];
        }
      }
    }
  }
  return vyska;
}

/** Adresy čárových objektů s danými symboly. */
function* cary(ocd, dv, symboly) {
  for (const p of rejstrik(dv, 12, 40)) {
    const adresa = dv.getUint32(p + 16, true);
    if (adresa && ocd[p + 28] === 2 && symboly.includes(dv.getInt32(p + 24, true) / 1000)) yield adresa;
  }
}

const zapisVysku = (dv, adresa, vyska) => dv.setInt32(adresa + 20, Math.round(vyska * JEDNOTKA_VYSKY), true);

/** Doplní výšky pomocným vrstevnicím. Vznikly ze stejných čar jako shapefile a jsou ve stejném pořadí. */
export function doplnVyskyPomocnych(ocd, { vysky }) {
  const dv = pohled(ocd);
  const adresy = [...cary(ocd, dv, POMOCNE)];
  if (adresy.length !== vysky.length) throw new Error(`Pomocných vrstevnic je ${adresy.length}, výšek ${vysky.length}.`);
  adresy.forEach((adresa, i) => zapisVysku(dv, adresa, vysky[i]));
}

/**
 * Doplní vrstevnicím nadmořskou výšku (upraví předaný soubor). Vrstevnice v mapě jsou vyhlazené,
 * výška je proto medián z přesných vrstevnic podél čáry, zaokrouhlený na interval.
 * @param {Uint8Array} ocd
 * @param {{mrizka: Map}} vysky – z nactiVysky()
 * @param {number} interval – m
 * @returns {{doplneno: number, bezVysky: number}}
 */
export function doplnVysky(ocd, { mrizka }, interval) {
  const dv = pohled(ocd);
  const doMetru = georeference(ocd, dv);
  const pocty = { doplneno: 0, bezVysky: 0 };
  for (const adresa of cary(ocd, dv, VRSTEVNICE)) {
    const body = [];
    const pocet = dv.getUint32(adresa + 44, true);
    for (let i = 0; i < pocet; i++) {
      const [x, y] = [dv.getInt32(adresa + 56 + i * 8, true), dv.getInt32(adresa + 60 + i * 8, true)];
      if (!(x & 3)) body.push([x >> 8, y >> 8]); // řídicí body křivek na čáře neleží
    }
    const krok = Math.max(1, body.length / MAX_BODU);
    const nalezene = [];
    for (let i = 0; i < body.length; i += krok) {
      const vyska = vyskaVBode(mrizka, ...doMetru(...body[Math.floor(i)]));
      if (vyska !== null) nalezene.push(vyska);
    }
    if (!nalezene.length) { pocty.bezVysky++; continue; }
    nalezene.sort((a, b) => a - b);
    const vyska = Math.round(nalezene[nalezene.length >> 1] / interval) * interval;
    zapisVysku(dv, adresa, vyska);
    pocty.doplneno++;
  }
  return pocty;
}
