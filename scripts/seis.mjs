/**
 * «Las 6 del día» (página Cuota 1,20+) → data/seis.json. Corre como proceso aparte al final del corte, después de
 * scripts/listas.mjs (los módulos de la app leen data/ al importarse, así que ven los datos nuevos).
 * El primer corte del día con candidatos deja fija la lista de hoy; cada corte liquida las pendientes con el
 * marcador de la agenda. Reglas en src/lib/football/seis.ts.
 *
 *   node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/seis.mjs <corte>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "data", "seis.json");
const corte = process.argv[2] || "manual";

const { dayBoard } = await import("../src/lib/football/page-data.ts");
const { bestPicks, cuotaRows } = await import("../src/lib/football/cuota-minima.ts");
const { freezeDay, settlePicks } = await import("../src/lib/football/seis.ts");
const { AGENDA } = await import("../src/lib/football/agenda.ts");
const { agendaToday } = await import("../src/lib/football/clock.ts");

let data = { rule: "", since: "2026-12-17", byDay: {} };
try {
  data = JSON.parse(fs.readFileSync(file, "utf8"));
} catch {
  /* sin archivo o dañado: se empieza de cero (el archivo se reescribe abajo) */
}
const rule =
  "«Las 6 del día» de la página Cuota 1,20+ (favorito con cuota de 1,20 o más que pasa el análisis), fijas desde el primer corte del día que las tiene; no se editan. Gana si el favorito gana; empate o derrota pierden. Resultado por apuesta de 1: cuota − 1 si gana, −1 si pierde.";
const today = agendaToday();
const stamp = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 19) + "-05:00";
const picks = bestPicks(cuotaRows(dayBoard(today).matches, Date.now()));
let next = freezeDay({ ...data, rule, byDay: data.byDay ?? {} }, today, picks, stamp, corte);
next = settlePicks(next, new Map(AGENDA.map((match) => [match.id, match])));
fs.writeFileSync(file, `${JSON.stringify(next)}\n`);
const saved = next.byDay[today];
console.log(`seis: hoy ${saved ? `${saved.picks.length} fijas desde ${saved.savedAt}` : "sin lista"}; ${Object.keys(next.byDay).length} días guardados.`);
