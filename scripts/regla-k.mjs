// Regla K EN PRUEBA (6 dic 2026; src/lib/football/regla-k.ts): registra sus selecciones en data/valor-k.json y las mide
// aparte. Corre después del corte (corte.yml) y del cierre de cada hora (cierre.yml). No manda correos ni toca
// «Valor del día». No es para apostar: se decide con la misma regla de 300/500.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { kKey, kTally, newKRows } from "../src/lib/football/regla-k.ts";
import { agendaIndex, resultsOf } from "../src/lib/football/review.ts";
import { mergeClosings } from "../src/lib/football/cierres.ts";

const ROOT = new URL("../data/", import.meta.url);
const read = (name, fallback) => (existsSync(new URL(name, ROOT)) ? JSON.parse(readFileSync(new URL(name, ROOT), "utf8")) : fallback);
const now = Date.now();
const savedAt = new Date(now - 5 * 3600 * 1000).toISOString().slice(0, 19) + "-05:00";

const toOdds = (cells) => cells.slice(0, 3).map((cell) => Number(cell.text));
const fromCut = (read("combo-odds.json", { matches: [] }).matches ?? []).map((item) => ({
  matchId: item.id,
  readAt: item.readAtBogota ?? "",
  source: "corte",
  books: (item.markets?.["1X2"] ?? [])
    .filter((book) => Array.isArray(book.cells) && book.cells.length >= 3 && !book.cells.slice(0, 3).some((cell) => cell.withdrawn))
    .map((book) => ({ house: String(book.house), odds: toOdds(book.cells) })),
}));
const fromHour = Object.entries(read("vigentes.json", { byMatch: {} }).byMatch ?? {}).map(([matchId, item]) => ({
  matchId,
  readAt: item.readAt ?? "",
  source: "hora",
  books: (item.books ?? []).filter((book) => Array.isArray(book.odds) && book.odds.length === 3).map((book) => ({ house: String(book.house), odds: book.odds })),
}));

const agenda = read("agenda.json", { matches: [] }).matches ?? [];
const file = read("valor-k.json", { picks: [] });
const picks = Array.isArray(file.picks) ? file.picks : [];
const fresh = newKRows([...fromCut, ...fromHour], agendaIndex(agenda), new Set(picks.map(kKey)), now, savedAt);
const all = [...picks, ...fresh];
const closings = mergeClosings(read("cierres-historico.json", { byMatch: {} }).byMatch ?? {}, read("cierres.json", { byMatch: {} }).byMatch ?? {});

writeFileSync(
  new URL("valor-k.json", ROOT),
  JSON.stringify(
    {
      // ...file conserva lo que el registro ya traía (por ejemplo stage, desde qué fecha mide la etapa 2).
      ...file,
      rule:
        "Regla K EN PRUEBA desde el 6 dic 2026 (Kaunitz, Zhong y Kreiner 2017): probabilidad = 1 / media de las cuotas de 3+ casas colombianas coherentes; selección si la mejor cuota supera 1 / (probabilidad − 0,05). Partidos a más de 130 min. Una fila por partido y resultado, la primera vez que aparece; no se edita. No es «Valor del día» y no es para apostar hasta que la medición lo decida.",
      updatedAt: savedAt,
      results: resultsOf(all, agendaIndex(agenda), closings),
      tally: kTally(all, agendaIndex(agenda)),
      picks: all,
    },
    null,
    1,
  ) + "\n",
);
console.log(`regla K: ${fresh.length} nuevas, ${all.length} en total.`);
