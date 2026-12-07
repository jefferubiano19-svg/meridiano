// Cierre de Pinnacle (The Odds API) de los partidos con selección de «Valor del día» o de la regla K, 10–130 min
// antes del inicio. Corre en cierre.yml después del cierre. Sin el secret ODDS_API_KEY no lee nada.
// Escribe data/pinnacle.json: cierres por partido, créditos restantes y el valor de cada regla contra Pinnacle.
// La clave nunca se escribe en archivos ni en la salida.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { checkKey, closingTargets, pinnacleEdge, readClosings } from "../src/lib/football/pinnacle.ts";

const ROOT = new URL("../data/", import.meta.url);
const read = (name, fallback) => (existsSync(new URL(name, ROOT)) ? JSON.parse(readFileSync(new URL(name, ROOT), "utf8")) : fallback);
const key = process.env.ODDS_API_KEY ?? "";
const now = Date.now();
const MIN_CREDITS = 20;

const v2 = [...(read("valor-registro.json", { picks: [] }).picks ?? []), ...(read("valor-hora.json", { picks: [] }).picks ?? [])];
const k = read("valor-k.json", { picks: [] }).picks ?? [];
const file = read("pinnacle.json", { byMatch: {} });
file.rule =
  "Cierre de Pinnacle (The Odds API, bookmaker pinnacle, mercado h2h) de los partidos con selección de «Valor del día» o de la regla K, leído entre 10 y 130 min antes del inicio por cierre.yml; queda la última lectura. summary: valor de cada regla contra la probabilidad sin margen (Shin) del cierre de Pinnacle. Solo ligas cubiertas (src/lib/football/pinnacle.ts).";
file.byMatch = file.byMatch ?? {};

const hide = (text) => (key ? String(text).split(key).join("***") : String(text));
if (!key) {
  console.log("pinnacle: sin ODDS_API_KEY; no se lee.");
} else if (file.usage?.remaining != null && file.usage.remaining < MIN_CREDITS) {
  console.log(`pinnacle: quedan ${file.usage.remaining} créditos (mínimo ${MIN_CREDITS}); no se lee hasta que se renueven.`);
  if (Date.parse(file.usage.at ?? "") < now - 7 * 24 * 3600 * 1000) file.usage.remaining = null;
} else {
  const targets = closingTargets([...v2, ...k], now);
  // Sin partidos que leer, se comprueba la clave cada 6 h con la lista de ligas (no gasta créditos).
  if (!targets.length && !(Date.parse(file.check?.at ?? "") > now - 6 * 3600 * 1000)) {
    const check = await checkKey(key, (url) => fetch(url, { signal: AbortSignal.timeout(20000) }));
    file.check = { at: new Date(now).toISOString(), ...check, ...(check.ok ? {} : { error: hide(check.error) }) };
    console.log(`pinnacle: clave ${check.ok ? `bien (${check.active} ligas activas)` : `con error: ${hide(check.error)}`}.`);
  }
  try {
    const result = await readClosings(targets, key, now, (url) => fetch(url, { signal: AbortSignal.timeout(20000) }));
    Object.assign(file.byMatch, result.byMatch);
    if (result.remaining != null) file.usage = { remaining: result.remaining, at: new Date(now).toISOString() };
    file.last = { at: new Date(now).toISOString(), targets: targets.length, found: Object.keys(result.byMatch).length, notFound: result.notFound, inactive: result.inactive, errors: result.errors.map(hide) };
    console.log(`pinnacle: ${targets.length} partidos, ${Object.keys(result.byMatch).length} con cierre de Pinnacle; créditos restantes: ${result.remaining ?? "?"}.`);
  } catch (error) {
    file.last = { at: new Date(now).toISOString(), error: hide(error?.message ?? error) };
    console.error("pinnacle:", hide(error?.message ?? error));
  }
}

const v2Edge = pinnacleEdge(v2, file.byMatch);
const kEdge = pinnacleEdge(k, file.byMatch);
file.summary = { v2: v2Edge, k: kEdge };
writeFileSync(new URL("pinnacle.json", ROOT), JSON.stringify(file, null, 1) + "\n");
