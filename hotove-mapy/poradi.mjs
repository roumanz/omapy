/**
 * Které mapy se vytvoří v tomhle spuštění: nejdřív embarga, která správnou mapu ještě nemají, pak obnova hotových, obojí od nejbližšího závodu.
 * Mapa, která by překročila limit běhů, počká na příště. Embarga se stejnou mapou (klic) ji sdílejí a limit zatíží jen jednou.
 */
export function vyberNaRadu(cekaji, { maMapu, klic, pocetBehu, maxBehu }) {
  const serazene = [...cekaji].sort((a, b) => Boolean(maMapu(a)) - Boolean(maMapu(b)) || a.do.localeCompare(b.do));
  const naRade = [];
  const mapy = new Set();
  let celkem = 0;
  for (const e of serazene) {
    if (!mapy.has(klic(e))) {
      const pocet = pocetBehu(e);
      if (mapy.size && celkem + pocet > maxBehu) continue;
      mapy.add(klic(e));
      celkem += pocet;
    }
    naRade.push(e);
  }
  return naRade;
}
