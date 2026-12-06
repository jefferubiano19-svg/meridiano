// Uso único (6 dic 2026): restaura de la historia de git las cuotas de cierre que data/cierres.json borró a los 30
// días, solo de partidos con selección de «Valor del día» o marca de valor, en data/cierres-historico.json. De cada
// partido toma la versión más reciente del historial (la última lectura antes del inicio). No toca cierres.json.
// Correr: node scripts/restaurar-cierres.mjs
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const read = (file) => JSON.parse(readFileSync(`data/${file}`, "utf8"));
const picks = [...(read("valor-registro.json").picks ?? []), ...(read("valor-hora.json").picks ?? []), ...(read("value-marks.json").marks ?? [])];
const measured = new Set(picks.map((pick) => pick.matchId));
const live = read("cierres.json").byMatch ?? {};
const commits = execFileSync("git", ["log", "--format=%H", "--reverse", "--", "data/cierres.json"], { encoding: "utf8", maxBuffer: 1 << 26 })
  .trim()
  .split("\n")
  .filter(Boolean);

const found = {};
const batch = spawn("git", ["cat-file", "--batch"], { stdio: ["pipe", "pipe", "inherit"] });
let buffer = Buffer.alloc(0);
const pending = [];
batch.stdout.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (pending.length) {
    const end = buffer.indexOf(10);
    if (end < 0) return;
    const header = buffer.subarray(0, end).toString();
    const size = Number(header.split(" ")[2]);
    if (!Number.isFinite(size)) {
      buffer = buffer.subarray(end + 1);
      pending.shift()(null);
      continue;
    }
    if (buffer.length < end + 1 + size + 1) return;
    const body = buffer.subarray(end + 1, end + 1 + size).toString();
    buffer = buffer.subarray(end + 1 + size + 1);
    pending.shift()(body);
  }
});
const show = (ref) => new Promise((resolve) => {
  pending.push(resolve);
  batch.stdin.write(`${ref}\n`);
});

for (const commit of commits) {
  const body = await show(`${commit}:data/cierres.json`);
  if (!body) continue;
  let byMatch = {};
  try {
    byMatch = JSON.parse(body).byMatch ?? {};
  } catch {
    continue;
  }
  for (const [id, row] of Object.entries(byMatch)) if (measured.has(id) && !(id in live)) found[id] = row;
}
batch.stdin.end();

const out = {
  rule: "Cuotas de cierre restauradas del historial de git (scripts/restaurar-cierres.mjs, 6 dic 2026) de partidos con selección o marca que cierres.json borró a los 30 días. No las escribe el corte; la revisión las junta con cierres.json (manda la de cierres.json).",
  restoredAt: new Date().toISOString(),
  commits: commits.length,
  byMatch: found,
};
writeFileSync("data/cierres-historico.json", `${JSON.stringify(out, null, 2)}\n`);
console.log(`commits revisados: ${commits.length}; cierres restaurados: ${Object.keys(found).length}; vivos: ${Object.keys(live).length}`);
