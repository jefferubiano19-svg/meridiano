// Una sola vez (7 dic 2026): archiva las selecciones registradas antes de ETAPA2_DESDE en data/archivo/etapa1/ sin
// cambiarlas, guarda su resumen final y deja en los registros activos solo las de la etapa 2. Idempotente: si el
// archivo ya existe, no lo vuelve a escribir y solo quita de los activos lo anterior al corte.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { splitByStage, ETAPA2_DESDE } from "../src/lib/football/etapas.ts";
import { agendaIndex, resultsOf } from "../src/lib/football/review.ts";
import { mergeClosings } from "../src/lib/football/cierres.ts";
import { kTally } from "../src/lib/football/regla-k.ts";

const DATA = new URL("../data/", import.meta.url);
const ARCHIVE = new URL("archivo/etapa1/", DATA);
const read = (url, fallback) => (existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : fallback);
const write = (url, value) => writeFileSync(url, JSON.stringify(value, null, 1) + "\n");
const FILES = ["valor-registro.json", "valor-hora.json", "valor-k.json"];

mkdirSync(ARCHIVE, { recursive: true });
const agenda = agendaIndex(read(new URL("agenda.json", DATA), { matches: [] }).matches ?? []);
const closings = mergeClosings(read(new URL("cierres-historico.json", DATA), { byMatch: {} }).byMatch ?? {}, read(new URL("cierres.json", DATA), { byMatch: {} }).byMatch ?? {});
const archived = {};
for (const name of FILES) {
  const file = read(new URL(name, DATA), { picks: [] });
  const { before, after } = splitByStage(file.picks ?? []);
  const target = new URL(name, ARCHIVE);
  if (!existsSync(target)) write(target, { ...file, archivedAt: new Date().toISOString(), note: `Etapa 1: selecciones registradas antes de ${ETAPA2_DESDE}. Archivo sin cambios.`, picks: before });
  archived[name] = read(target, { picks: [] }).picks;
  write(new URL(name, DATA), { ...file, stage: { since: ETAPA2_DESDE, archive: `data/archivo/etapa1/${name}` }, picks: after });
  console.log(`${name}: ${before.length} archivadas, ${after.length} quedan en la etapa 2.`);
}

const summaryUrl = new URL("resumen.json", ARCHIVE);
if (!existsSync(summaryUrl)) {
  const v2 = [...archived["valor-registro.json"], ...archived["valor-hora.json"]];
  const k = archived["valor-k.json"];
  const sum = (picks) => ({ picks: picks.length, ...resultsOf(picks, agenda, closings), tally: kTally(picks, agenda) });
  write(summaryUrl, { until: ETAPA2_DESDE, at: new Date().toISOString(), valorDelDia: sum(v2), reglaK: sum(k) });
}
console.log("resumen:", JSON.stringify(read(summaryUrl, {}).valorDelDia?.tally));
