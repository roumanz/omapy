// Načítá se před příkazem omapa (node --import). Spadlé spojení zkusí po chvíli znovu, aby jeden výpadek
// nezahodil celou mapu. Co nevyjde ani pak, zapíše do souboru ZAZNAM_SITE: jen jméno serveru a důvod.
import { appendFileSync } from 'node:fs';
import { setTimeout as pockej } from 'node:timers/promises';

const PAUZY = (process.env.PAUZY_SITE || '5000,20000').split(',').map(Number); // ms
const puvodni = globalThis.fetch;

globalThis.fetch = async (vstup, moznosti = {}) => {
  const opakovat = !(vstup instanceof Request) && (moznosti.method || 'GET').toUpperCase() === 'GET';
  for (let pokus = 0; ; pokus++) {
    try {
      const odpoved = await puvodni(vstup, moznosti);
      if (odpoved.status >= 400) zapis(vstup, odpoved.status);
      return odpoved;
    } catch (chyba) {
      if (opakovat && pokus < PAUZY.length && !moznosti.signal?.aborted) {
        await pockej(PAUZY[pokus]);
        continue;
      }
      const pricina = chyba.cause?.errors?.[0] ?? chyba.cause ?? chyba;
      zapis(vstup, typeof pricina.code === 'string' ? pricina.code : pricina.name);
      throw chyba;
    }
  }
};

function zapis(vstup, duvod) {
  if (!process.env.ZAZNAM_SITE) return;
  appendFileSync(process.env.ZAZNAM_SITE, `${new URL(vstup.url || vstup).host} ${duvod}\n`);
}
