/**
 * Čitelnost sprintové mapy ze Sprintovky podle ISSprOM 2019-2, revize 6 (leden 2024).
 * Nic, přes co se nesmí, se nemaže, neposouvá ani nepřidává. Hlídá to zkontroluj(), jinak úprava skončí chybou a mapa zůstane původní.
 */
import {
  Mrizka, delkaCary, indexPloch, lomene, mezeCest, nacti, navzorkuj, obal, sBody, vzdalenost, zjednodus,
} from './omap.mjs';

// Rozměry v mm na papíře 1 : 4 000.
const MEZERA = 0.15; // mezi čarami stejné barvy
const NEJMENSI_PLOCHA = { 401: 0.5, 402: 6.25, 403: 1, 405: 0.5, 408: 0.5 }; // mm²
const NEJKRATSI = { 505.1: 4.25, 505.2: 4.25, 518: 3 };
const PLOCHY = ['301', '401', '402', '403', '405', '408', '411', '412', '501.5', '501.11', '520', '521', '522'];
/** Šířky čar včetně hran cest. */
const SIRKY = {
  305: 0.21, '411.1': 0.4, '501.1': 0.1, '501.7': 0.7, '501.8': 0.95, 505.1: 0.59, 505.2: 0.74,
  506: 0.27, 507: 0.27, '509.1': 0.45, '513.2': 0.21, 515: 0.4, 516: 0.21, 518: 0.4, '520.1': 0.1,
};
const BODY = { 311: 0.9, 417: 1.2, 418: 0.8, 526: 1 }; // vnější průměry
/** Přes co se nesmí: z těchhle prvků úprava nikdy nic neubere ani neposune. */
const PREKAZKY = ['301', '411', '411.1', '515', '518', '520', '521'];
const CERNE_CARY = ['501.1', '506', '507', '513.2', '515', '516', '518', '520.1'];

const MM = 1000;
const MM2 = 1e6;
const KROK = 100; // po kolika tisícinách mm se zkoumají čáry
const BEZNE = ['401', '402', '403', '405', '408', '501.5', '501.11']; // plochy, po kterých se smí běžet
const TEZKE = ['515', '518', '513.2', '516', '521']; // čáry důležitější než obrubník

const VODA = { pas: 300, podMostem: 1.5 * MM };
const NAVAZNOST = 10 * MM;
const KE_KRESBE = 1.2 * MM; // cesta, která končí takhle blízko jiné kresby, k ní nejspíš vede
const STROM = { mezera: 100, maxPosun: 1000 };
const OBRUBNIK = { minUsek: 0.6 * MM, minZbytek: 0.75 * MM, maxUhel: Math.cos((25 * Math.PI) / 180) };
const OKRAJ_520 = { dosah: 260, dosahPlotu: 600, dosahCesty: 900, minUsek: 1 * MM, ostrov: 4 * MM2 };
const PLOTY = ['515', '518', '411.1', '513.2', '516'];
const CESTY = ['501.7', '501.8', '505.1', '505.2']; // mají vlastní černý okraj, vzdálenost se měří od osy

/** Vrátí { omap, zprava, zmeny }: upravenou mapu, počty úprav a místa, kde se co změnilo. P je pripravPlochy(Clipper). */
export function upravCitelnost(text, P) {
  const { objekty, zapis, symboly } = nacti(text);
  const idSymbolu = new Map([...symboly].map(([id, kod]) => [kod, id]));
  const zprava = {};
  const zapocti = (co, kolik = 1) => { zprava[co] = (zprava[co] || 0) + kolik; };
  const zmeny = []; // co a kde se změnilo, pro značky v mapě
  const oznac = (co, udaje) => zmeny.push({ co, ...udaje });
  const zmena = new Map(); // index objektu → náhrada (prázdné pole = vypustit)
  const pridane = [];
  const seSymbolem = (o, kod) => ({ ...o, kod, xml: o.xml.replace(/symbol="\d+"/, `symbol="${idSymbolu.get(kod)}"`) });

  const cesty = objekty.map((o) => (o.typ === '1' ? lomene(o.body) : []));
  const obsahy = objekty.map((o) => (o.typ === '1' && PLOCHY.includes(o.kod) ? P.plocha(cesty[o.index]) : null));
  const s = (...kody) => objekty.filter((o) => kody.includes(o.kod));
  const plochy = (...kody) => s(...kody).flatMap((o) => obsahy[o.index] || []);
  // Každý objekt zvlášť: díra dlažby by jinak mohla připadnout domu, který stojí na jejím okraji.
  const kusy = (...kody) => s(...kody).flatMap((o) => P.kusy(obsahy[o.index] || []));
  const uzavreny = (c) => [...c, c[0]];
  const veVode = indexPloch(kusy('301'));

  // Všechny objekty s čarou poblíž, kvůli návaznosti krátkých kousků
  const sit = new Mrizka();
  for (const o of objekty) {
    if (SIRKY[o.kod]) cesty[o.index].forEach((c) => sit.vlozCaru(c, o));
    if (['521', '522', '301'].includes(o.kod)) obsahy[o.index].forEach((c) => sit.vlozCaru(uzavreny(c), o));
  }
  const osamocena = (o) => cesty[o.index].every((c) => [c[0], c.at(-1)].every((b) => !sit.nejblizsi(b, 350, (co) => co !== o)));

  // Končí kousek cesty u jiné kresby (dům, schody, lávka, chodník), nebo míří na konec jiné cesty? Pak to není zbytek dat.
  const cile = new Mrizka();
  for (const o of objekty) {
    if (/^5(0[1-9]|1[2-9]|2[12]|32)/.test(o.kod) && o.typ === '1') (obsahy[o.index]?.map(uzavreny) || cesty[o.index]).forEach((c) => cile.vlozCaru(c, o));
  }
  const vedeKeKresbe = (o) => cesty[o.index].some((c) => [c[0], c.at(-1)].some((b) => cile.nejblizsi(b, KE_KRESBE, (co) => co !== o)));
  const konceCest = objekty.filter((o) => /^50[5-7]|^501\.[78]/.test(o.kod))
    .flatMap((o) => cesty[o.index].flatMap((c) => [c[0], c.at(-1)].map((b) => ({ ...b, o }))));
  const pokracuje = (o) => cesty[o.index].some((c) => [[c[0], c[1]], [c.at(-1), c.at(-2)]].some(([b, vedle]) => {
    const l = vzdalenost(b, vedle) || 1;
    const [ux, uy] = [(b.X - vedle.X) / l, (b.Y - vedle.Y) / l];
    return konceCest.some((k) => {
      const [dx, dy] = [k.X - b.X, k.Y - b.Y];
      const podel = dx * ux + dy * uy;
      return k.o !== o && podel > 0 && podel < NAVAZNOST && Math.abs(dx * uy - dy * ux) < podel * 0.35 + 500;
    });
  }));

  // 1. Smyčky vrstevnic celé v korytě: hladina je rovná, je to jen nepřesnost výškového modelu.
  // Vrstevnice, která z koryta vystupuje na břeh, zůstává. Zkrátit ji napříč by vymýšlelo tvar břehu.
  {
    const koryto = P.posun(P.uzavri(P.sjednot(plochy('301')), VODA.podMostem), VODA.pas); // i pod mosty
    const vKoryte = indexPloch(P.kusy(koryto));
    for (const o of s('101', '102')) {
      const c = cesty[o.index][0];
      if (vzdalenost(c[0], c.at(-1)) >= 20 || !c.some(veVode) || !navzorkuj(c, KROK).every(vKoryte)) continue;
      zmena.set(o.index, []);
      zapocti('vrstevnice: vypuštěné smyčky celé v korytě');
      oznac('vypuštěná vrstevnice', { pryc: [c] });
    }
  }
  // 2. Plochy pod limitem převezmou symbol okolí. Mění se jen mezi plochami, po kterých se smí běžet.
  {
    const indexy = new Map(BEZNE.map((k) => [k, indexPloch(kusy(k))]));
    const vPrekazce = indexPloch(kusy('301', '411', '520', '521'));
    // Zpevněné plochy ne: malý kousek bývá mostovka lávky nebo průchod mezi domy.
    for (const kod of ['401', '402', '403', '405', '408']) {
      const objektyKodu = s(kod).map((o) => ({ o, meze: mezeCest(obsahy[o.index]) }));
      for (const kus of P.kusy(P.sjednot(plochy(kod)))) {
        if (P.obsah(kus) / MM2 >= NEJMENSI_PLOCHA[kod]) continue;
        // Malá 402 je podle normy 401; u ostatních rozhoduje, s čím plocha sousedí většinou obvodu.
        const sousedi = {};
        const obrys = navzorkuj(uzavreny(kus[0]), KROK);
        const vne = P.posun([kus[0]], 120);
        const okoli = navzorkuj(uzavreny(vne[0]), KROK).filter((b) => !vPrekazce(b));
        for (const b of okoli) {
          const k = BEZNE.find((x) => x !== kod && indexy.get(x)(b));
          if (k) sousedi[k] = (sousedi[k] || 0) + 1;
        }
        const [soused, pocet] = Object.entries(sousedi).sort((a, b) => b[1] - a[1])[0] || [];
        const cil = kod === '402' ? '401' : pocet >= obrys.length * 0.5 && soused;
        if (!cil) { zapocti('malé plochy ponechané (nesousedí s jednou běžnou plochou)'); continue; }
        const m = mezeCest([kus[0]]);
        for (const { o, meze } of objektyKodu) {
          if (meze.x0 < m.x0 - 10 || meze.x1 > m.x1 + 10 || meze.y0 < m.y0 - 10 || meze.y1 > m.y1 + 10) continue;
          zmena.set(o.index, [seSymbolem(o, cil)]);
          zapocti(`malé plochy: ${kod} → ${cil}`);
          oznac(`plocha ${kod} → ${cil}`, { bod: { X: (m.x0 + m.x1) / 2, Y: (m.y0 + m.y1) / 2 } });
        }
      }
    }
  }

  // 3. Krátké osamocené čáry: plot pod 3 mm se podle normy kreslí jako zeď, zbytek cesty bez návaznosti se vypustí
  for (const o of s('518', '505.1', '505.2')) {
    const delka = cesty[o.index].reduce((d, c) => d + delkaCary(c), 0) / MM;
    if (delka >= NEJKRATSI[o.kod] || !osamocena(o)) continue;
    if (o.kod !== '518' && (vedeKeKresbe(o) || pokracuje(o))) { zapocti('kousky cest ponechané (někam vedou)'); continue; }
    zmena.set(o.index, o.kod === '518' ? [seSymbolem(o, '515')] : []);
    if (o.kod === '518') oznac('plot 518 → 515', { bod: cesty[o.index][0][Math.floor(cesty[o.index][0].length / 2)] });
    else oznac('vypuštěný kousek cesty', { pryc: cesty[o.index] });
    zapocti(o.kod === '518' ? 'krátký plot 518 → zeď 515' : `vypuštěné osamocené kousky cest ${o.kod}`);
  }

  // 4. Obrubník souběžný s plotem, zdí nebo domem blíž než 0,15 mm splývá s důležitější čarou
  const tezke = new Mrizka();
  for (const o of s(...TEZKE)) (obsahy[o.index]?.map(uzavreny) || cesty[o.index]).forEach((c) => tezke.vlozCaru(c, o.kod));
  const polovina = (kod) => ((SIRKY[kod] ?? 0.14) / 2) * MM;
  for (const o of s('501.1')) {
    if (cesty[o.index].length !== 1) continue;
    const body = navzorkuj(cesty[o.index][0], KROK);
    body.push(cesty[o.index][0].at(-1));
    const splyva = body.map((b, i) => {
      const [p, q] = [body[Math.max(0, i - 2)], body[Math.min(body.length - 1, i + 2)]];
      const l = vzdalenost(p, q) || 1;
      for (const u of tezke.hledej(b, 450)) {
        const lu = vzdalenost(u.a, u.b);
        if (!lu) continue;
        const soubezne = Math.abs(((q.X - p.X) * (u.b.X - u.a.X) + (q.Y - p.Y) * (u.b.Y - u.a.Y)) / (l * lu)) > OBRUBNIK.maxUhel;
        if (soubezne && tezke.vzdalenostUseku(b, u) - polovina(u.co) - 50 < MEZERA * MM) return true;
      }
      return false;
    });
    const zbyle = [];
    let [cast, vypusteno] = [[], 0];
    for (let i = 0; i < body.length; i++) {
      let j = i;
      while (splyva[i] && splyva[j + 1]) j++;
      if (splyva[i] && delkaCary(body.slice(i, j + 1)) >= OBRUBNIK.minUsek) {
        if (cast.length > 1) zbyle.push(cast);
        cast = [];
        vypusteno += delkaCary(body.slice(i, j + 1));
        oznac('vypuštěný obrubník', { pryc: [body.slice(i, j + 1)] });
        i = j;
      } else cast.push(body[i]);
    }
    if (!vypusteno) continue;
    if (cast.length > 1) zbyle.push(cast);
    zapocti('obrubník splývající s plotem, zdí nebo domem: vypuštěno mm', Math.round(vypusteno / 100) / 10);
    for (const c of zbyle) if (delkaCary(c) < OBRUBNIK.minZbytek) oznac('vypuštěný obrubník', { pryc: [c] });
    zmena.set(o.index, zbyle.filter((c) => delkaCary(c) >= OBRUBNIK.minZbytek).map((c) => sBody(o, naBody(zjednodus(c, 8)))));
  }

  // 5. Zakázaný prostor musí mít černý okraj (0,1 mm); kde chybí, doplní se 520.1 přesně po hranici plochy
  {
    const cerne = new Mrizka();
    const ohranicuje = [...CERNE_CARY, '411.1', '501.7', '501.8', '505.1', '505.2'];
    for (const o of objekty) {
      const nahrada = zmena.get(o.index) || [o];
      if (ohranicuje.includes(o.kod)) nahrada.forEach((n) => (n === o ? cesty[o.index] : lomene(n.body)).forEach((c) => cerne.vlozCaru(c, o.kod)));
      // Neprostupná vegetace je hranice sama o sobě.
      if (['521', '522', '301', '411'].includes(o.kod)) obsahy[o.index].forEach((c) => cerne.vlozCaru(uzavreny(c), o.kod));
    }
    const okrajMapy = new Mrizka();
    okrajMapy.vlozCaru(uzavreny(obal(objekty.flatMap((o) => obsahy[o.index] || []).flat())), 'okraj');
    // Uzavření o 0,1 mm: vlasová škvíra uvnitř jedné zahrady není hranice.
    const viditelne = P.uzavri(P.odecti(plochy('520'), P.sjednot(plochy('521', '522', '301', '411'))), 100);
    for (const c of viditelne) {
      if (P.obsah([c]) < 0 && P.obsah([c]) > -OKRAJ_520.ostrov) continue; // skvrna uvnitř zahrady není místo, kam se smí
      let body = navzorkuj(uzavreny(c), KROK);
      let chybi = body.map((b) => !cerne.nejblizsi(b, OKRAJ_520.dosah) && !cerne.nejblizsi(b, OKRAJ_520.dosahPlotu, (kod) => PLOTY.includes(kod))
        && !cerne.nejblizsi(b, OKRAJ_520.dosahCesty, (kod) => CESTY.includes(kod)) && !okrajMapy.nejblizsi(b, 150));
      const i0 = chybi.indexOf(false);
      if (i0 > 0) [body, chybi] = [body, chybi].map((p) => [...p.slice(i0), ...p.slice(0, i0)]);
      for (let i = 0; i < body.length; i++) {
        if (!chybi[i]) continue;
        let j = i;
        while (chybi[j + 1]) j++;
        const usek = body.slice(Math.max(0, i - 2), j + 3);
        if (delkaCary(usek) >= OKRAJ_520.minUsek) {
          pridane.push(novaCara(idSymbolu.get('520.1'), '520.1', zjednodus(usek, 10)));
          oznac('doplněný okraj 520', { pridano: [usek] });
          zapocti('520: doplněný chybějící okraj, mm', Math.round(delkaCary(usek) / 100) / 10);
        }
        i = j;
      }
    }
  }

  // 6. Strom nebo keř nakreslený přes plot, zeď či dům se odsune na své straně, nejvýš o 1 mm
  {
    const okraje = new Mrizka();
    s('501.1', '520.1', '411.1').forEach((o) => cesty[o.index].forEach((c) => okraje.vlozCaru(c, o.kod)));
    const volnaPlocha = indexPloch(kusy('401', '402', '403', '405', '408'));
    const zabrano = indexPloch(kusy('301', '411', '501.5', '501.11', '520', '521'));
    const hotove = new Mrizka();
    const body = objekty.filter((o) => o.typ === '0' && BODY[o.kod]);
    const vlozBod = (X, Y, o) => hotove.vloz({ x0: X, x1: X, y0: Y, y1: Y }, { X, Y, r: (BODY[o.kod] / 2) * MM, o });
    body.forEach((o) => vlozBod(o.body[0].x, o.body[0].y, o));
    for (const o of body.filter((b) => ['417', '418'].includes(b.kod))) {
      const [b, r] = [{ X: o.body[0].x, Y: o.body[0].y }, (BODY[o.kod] / 2) * MM];
      const prekazi = (q) => [...tezke.hledej(q, r + 400)].some((u) => tezke.vzdalenostUseku(q, u) < r + polovina(u.co) + STROM.mezera);
      if (![...tezke.hledej(b, r + 200)].some((u) => tezke.vzdalenostUseku(b, u) < r)) continue;
      const volne = (q) => volnaPlocha(q) && !zabrano(q) && !prekazi(q) && !okraje.nejblizsi(q, r)
        && ![...hotove.hledej(q, 1500)].some((d) => d.o !== o && vzdalenost(q, d) < r + d.r + MEZERA * MM)
        && ![tezke, okraje].some((m) => [...m.hledej({ X: (b.X + q.X) / 2, Y: (b.Y + q.Y) / 2 }, 700)].some((u) => protinaji(b, q, u.a, u.b)));
      let cil = null;
      for (let d = 100; d <= STROM.maxPosun && !cil; d += 100) {
        for (let k = 0; k < 24 && !cil; k++) {
          const q = { X: Math.round(b.X + d * Math.cos((k * Math.PI) / 12)), Y: Math.round(b.Y + d * Math.sin((k * Math.PI) / 12)) };
          if (volne(q)) cil = q;
        }
      }
      if (!cil) { zapocti('stromy a keře na plotě ponechané (není kam odsunout)'); continue; }
      vlozBod(cil.X, cil.Y, o);
      zmena.set(o.index, [sBody(o, [{ ...o.body[0], x: cil.X, y: cil.Y }])]);
      zapocti('stromy a keře odsunuté od plotů, zdí a domů');
      oznac('odsunutý strom nebo keř', { bod: cil, odkud: b });
    }
  }

  const vysledne = [...objekty.flatMap((o) => zmena.get(o.index) ?? [o]), ...pridane];
  zkontroluj(objekty, vysledne);
  // Nové čáry musí zůstat ve stejné části mapy jako ostatní, zapis() je řadí podle ní.
  return { omap: zapis(vysledne), zprava, zmeny };
}

const naBody = (c) => c.map((b) => ({ x: b.X, y: b.Y, f: 0 }));

function novaCara(symbol, kod, c) {
  const souradnice = c.map((b) => `${Math.round(b.X)} ${Math.round(b.Y)};`).join('');
  return {
    cast: 0, typ: '1', kod, body: naBody(c), nova: true,
    xml: `<object type="1" symbol="${symbol}"><coords count="${c.length}">${souradnice}</coords><pattern rotation="0.0000"><coord x="0" y="0"/></pattern></object>`,
  };
}

function protinaji(a, b, c, d) {
  const strana = (p, q, r) => Math.sign((q.X - p.X) * (r.Y - p.Y) - (q.Y - p.Y) * (r.X - p.X));
  return strana(a, b, c) !== strana(a, b, d) && strana(c, d, a) !== strana(c, d, b);
}

/** Pojistka: překážky, tiráž, embargo a výškové body musí zůstat přesně takové, jaké byly. */
function zkontroluj(pred, po) {
  const nedotknutelne = [...PREKAZKY, '990', '991', '992', '993', '509.1', '512.1', '512.2', '512.3', '513.2', '516', '522'];
  const bezSymbolu = (o) => o.xml.replace(/symbol="\d+"/, '');
  const [stare, nove] = [pred, po].map((x) => x.filter((o) => nedotknutelne.includes(o.kod)));
  if (stare.length !== nove.length) throw new Error(`Změnil se počet překážek: ${stare.length} → ${nove.length}`);
  stare.forEach((o, i) => {
    if (bezSymbolu(o) !== bezSymbolu(nove[i])) throw new Error(`Změnil se objekt ${o.kod} č. ${o.index}`);
    if (o.kod !== nove[i].kod && !(o.kod === '518' && nove[i].kod === '515')) throw new Error(`Změnil se symbol ${o.kod} → ${nove[i].kod}`);
  });
  const zmizele = pred.filter((o) => !['101', '102', '501.1', '505.1', '505.2'].includes(o.kod)).length
    - po.filter((o) => !o.nova && !['101', '102', '501.1', '505.1', '505.2'].includes(o.kod)).length;
  if (zmizele) throw new Error(`Zmizely objekty, které se mazat nemají: ${zmizele}`);
}
