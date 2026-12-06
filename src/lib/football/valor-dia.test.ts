import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dayValue, type StoredMatch } from "./valor-dia";

/* Pruebas del paso «valor-del-dia» del corte (scripts/corte.mjs → main): con las cuotas guardadas en combo-odds.json
 * y la agenda, qué selecciones de «Valor del día» se registran (valor-registro.json), cuáles van al aviso y qué
 * «Favorito con valor» (en prueba) se guarda en favoritos-registro.json. Los datos van como los lee el corte. */

const NOW = Date.parse("2026-11-22T12:00:00-05:00");
const MIN = 60 * 1000;
const STARTED = "2026-11-22T12:00:05-05:00";
const READ = "2026-11-22T11:40:00-05:00";
/** Hora de inicio en Bogotá a `minutes` minutos de NOW. */
const at = (minutes: number) => `${new Date(NOW + minutes * MIN - 5 * 3600 * 1000).toISOString().slice(0, 19)}-05:00`;

const book = (house: string, odds: number[], withdrawn: number[] = []) => ({
  house,
  cells: odds.map((price, index) => ({ text: String(price), ...(withdrawn.includes(index) ? { withdrawn: true } : {}) })),
});
/** Cuatro casas: la mejor del local (Stake 1,95) da +4,8 % contra el consenso (53,7 %). Sin favorito de 65 %. */
const plain = [book("Betano.co", [1.8, 3.6, 4.6]), book("Wplay.co", [1.75, 3.7, 4.8]), book("bwin.co", [1.78, 3.5, 4.7]), book("Stake.latam", [1.95, 3.4, 4.2])];
/** Empate no válido del local: Betano 1,45 da +4,3 % con el consenso de `plain`; la visita (20 %) no llega al 40 %. */
const dnb = [book("Betano.co", [1.45, 3.2]), book("Wplay.co", [1.3, 3]), book("bwin.co", [1.32, 3.1])];
/** Doble oportunidad 1X a 1,33 (+7 % con ese consenso): desde el 6 dic 2026 no entra en «Valor del día». */
const dc = [book("Betano.co", [1.33, 1.2, 1.3]), book("Wplay.co", [1.25, 1.2, 1.3]), book("bwin.co", [1.22, 1.2, 1.3])];
/** Favorito de 70 % sin valor en el consenso, con valor (+7,2 %) según la corrección de favoritos: solo «Favorito con valor». */
const favorite = [book("Betano.co", [1.36, 4.8, 8.5]), book("Wplay.co", [1.38, 4.6, 8]), book("bwin.co", [1.37, 4.7, 8.2]), book("Stake.latam", [1.47, 4.5, 7.5])];

const match = (id: string, markets: StoredMatch["markets"], extra: Partial<StoredMatch> = {}): StoredMatch => ({ id, readAtBogota: READ, markets, ...extra });
const agendaRow = (id: string, minutes = 300, status = "por-jugar") => [id, at(minutes), "SPAIN: LaLiga", `Local ${id}`, `Visita ${id}`, status];

const run = (combo: StoredMatch[], over: Partial<Parameters<typeof dayValue>[0]> = {}) =>
  dayValue({
    combo,
    agenda: new Map(combo.map((item) => [item.id, agendaRow(item.id)])),
    registered: [],
    favoriteIds: [],
    now: NOW,
    started: STARTED,
    ...over,
  });

const near = (got: number, want: number) => assert.ok(Math.abs(got - want) < 1e-12, `${got} ≠ ${want}`);

describe("«Valor del día» del corte: selecciones 1X2", () => {
  it("registra la mejor cuota con valor, con los datos de la agenda, la casa sin dominio y la hora de la lectura", () => {
    const got = run([match("a", { "1X2": plain })]);
    assert.equal(got.fresh.length, 1);
    const [fresh] = got.fresh;
    assert.equal(Object.keys(fresh).join(","), "matchId,home,away,competition,kickoff,outcomeIndex,prob,house,odds,ev");
    assert.deepEqual(
      { ...fresh, prob: 0, ev: 0 },
      { matchId: "a", home: "Local a", away: "Visita a", competition: "SPAIN: LaLiga", kickoff: at(300), outcomeIndex: 0, prob: 0, house: "Stake", odds: 1.95, ev: 0 },
    );
    near(fresh.prob, 0.5373720312656305);
    near(fresh.ev, 0.047875460967979455);
    assert.deepEqual(got.rows, [{ ...fresh, readAt: READ, savedAt: STARTED, rule: "v2" }]);
    assert.notEqual(got.rows[0], got.fresh[0]);
    assert.deepEqual(got.favorites, []);
  });

  it("sin hora de lectura guardada, readAt es null", () => {
    assert.equal(run([match("a", { "1X2": plain }, { readAtBogota: undefined })]).rows[0].readAt, null);
  });

  it("solo partidos de la agenda por jugar que empiezan en más de 10 min", () => {
    const combo = [match("a", { "1X2": plain })];
    const with_ = (row: unknown[]) => run(combo, { agenda: new Map([["a", row]]) }).fresh.length;
    assert.equal(run(combo, { agenda: new Map() }).fresh.length, 0);
    assert.equal(with_(agendaRow("a", 300, "en-juego")), 0);
    assert.equal(with_(agendaRow("a", 300, "finalizado")), 0);
    assert.equal(with_(agendaRow("a", 10)), 0);
    assert.equal(with_(agendaRow("a", 11)), 1);
    assert.equal(run(combo, { agenda: new Map([["a", agendaRow("a", 10)]]), now: NOW - 1 }).fresh.length, 1);
    assert.equal(with_(["a", "sin hora", "X", "L", "V", "por-jugar"]), 0);
  });

  it("solo casas colombianas con las tres cuotas vigentes; con menos de 3 no hay consenso", () => {
    const three = plain.slice(1);
    assert.equal(run([match("a", { "1X2": three })]).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": [book("bet365.us", [1.8, 3.6, 4.6]), ...three.slice(1)] })]).fresh.length, 0);
    assert.equal(run([match("a", { "1X2": [book("Betano.co", [1.8, 3.6, 4.6], [2]), ...three.slice(1)] })]).fresh.length, 0);
    assert.equal(run([match("a", { "1X2": [book("Betano.co", [1.8, 3.6]), ...three.slice(1)] })]).fresh.length, 0);
    assert.equal(run([match("a", { "1X2": [{ house: "Betano.co" }, ...three.slice(1)] })]).fresh.length, 0);
    assert.equal(run([match("a", {})]).fresh.length, 0);
    assert.equal(run([match("a", undefined)]).fresh.length, 0);
  });

  it("una retirada en la primera cuota también saca a la casa", () => {
    const three = plain.slice(1);
    assert.equal(run([match("a", { "1X2": [book("Betano.co", [1.8, 3.6, 4.6], [0]), ...three.slice(1)] })]).fresh.length, 0);
  });

  it("una casa con margen imposible deja sin consenso aunque haya mejor cuota: ni selección ni favorito", () => {
    const got = run([match("a", { "1X2": [...plain.slice(1, 3), book("Stake.latam", [1.5, 2.5, 3])] }), match("f", { "1X2": [...favorite.slice(0, 2), book("Stake.latam", [1.5, 2.5, 3])] })]);
    assert.deepEqual([got.fresh, got.favorites], [[], []]);
  });

  it("una hora de lectura vacía se guarda tal cual (no como null)", () => {
    assert.equal(run([match("a", { "1X2": plain }, { readAtBogota: "" })]).rows[0].readAt, "");
    assert.equal(run([match("f", { "1X2": favorite }, { readAtBogota: "" })]).favorites[0].readAt, "");
  });

  it("de una fila con más de tres cuotas usa las tres primeras; una retirada después de la tercera no cuenta", () => {
    const four = [book("Betano.co", [1.8, 3.6, 4.6, 9], [3]), ...plain.slice(1)];
    const got = run([match("a", { "1X2": four })]);
    assert.deepEqual(got.fresh.map((pick) => [pick.house, pick.odds]), [["Stake", 1.95]]);
  });

  it("no registra lo ya registrado (corte o cada hora), ni dos veces en la misma vuelta", () => {
    assert.equal(run([match("a", { "1X2": plain })], { registered: [{ matchId: "a", outcomeIndex: 0 }] }).fresh.length, 0);
    assert.equal(run([match("a", { "1X2": plain })], { registered: [{ matchId: "a", outcomeIndex: 2 }, { matchId: "b", outcomeIndex: 0 }] }).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": plain })], { registered: [{ matchId: "a", market: "dnb", outcomeIndex: 0 }] }).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": plain }), match("a", { "1X2": plain })]).rows.length, 1);
  });
});

describe("«Valor del día» del corte: empate no válido y doble oportunidad", () => {
  const sameVisit = { doubleReadAt: READ };

  it("empate no válido con el consenso 1X2 de la misma visita, después de la 1X2 del partido; doble oportunidad no", () => {
    const got = run([match("a", { "1X2": plain, dc, dnb }, sameVisit), match("b", { "1X2": plain })]);
    assert.deepEqual(
      got.fresh.map((pick) => [pick.matchId, pick.market ?? "1x2", pick.outcomeIndex, pick.house, pick.odds]),
      [
        ["a", "1x2", 0, "Stake", 1.95],
        ["a", "dnb", 0, "Betano", 1.45],
        ["b", "1x2", 0, "Stake", 1.95],
      ],
    );
    const fresh = got.fresh[1];
    assert.equal(Object.keys(fresh).join(","), "matchId,home,away,competition,kickoff,market,outcomeIndex,prob,pDraw,house,odds,ev");
    near(fresh.pDraw as number, 0.2641603103461049);
    near(fresh.ev, 0.0433497556812692);
    assert.deepEqual(got.rows[1], { ...fresh, readAt: READ, savedAt: STARTED, rule: "v2" });
    assert.notEqual(got.rows[1], fresh);
  });

  it("con dobles de otra visita, o sin hora de los dobles, no se usan", () => {
    assert.equal(run([match("a", { "1X2": plain, dnb }, { doubleReadAt: "2026-11-22T09:00:00-05:00" })]).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": plain, dnb })]).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": plain, dnb }, { readAtBogota: undefined, doubleReadAt: undefined })]).fresh.length, 1);
    assert.equal(run([match("a", { "1X2": plain, dnb }, { readAtBogota: "", doubleReadAt: "" })]).fresh.length, 1);
  });

  it("solo filas colombianas de dos cuotas vigentes", () => {
    const only = (rows: ReturnType<typeof book>[]) => run([match("a", { "1X2": plain, dnb: rows }, sameVisit)]).fresh.length;
    assert.equal(only([book("Betano.co", [1.45, 3.2], [1]), ...dnb.slice(1)]), 1);
    assert.equal(only([book("Betano.co", [1.45, 3.2], [0]), ...dnb.slice(1)]), 1);
    assert.equal(only([book("Betano.co", [1.45, 3.2, 9]), ...dnb.slice(1)]), 1);
    assert.equal(only([book("bet365.us", [1.45, 3.2]), ...dnb.slice(1)]), 1);
    assert.equal(only([{ house: "Betano.co" } as ReturnType<typeof book>, ...dnb.slice(1)]), 1);
    assert.equal(only([book("BetPlay", [1.45, 3.2]), ...dnb.slice(1)]), 2);
  });

  it("no registra un empate no válido ya registrado; su clave no es la del 1X2", () => {
    const got = run([match("a", { "1X2": plain, dnb }, sameVisit)], { registered: [{ matchId: "a", market: "dnb", outcomeIndex: 0 }] });
    assert.deepEqual(got.fresh.map((pick) => pick.market ?? "1x2"), ["1x2"]);
    const twice = run([match("a", { "1X2": plain, dnb }, sameVisit), match("a", { "1X2": plain, dnb }, sameVisit)]);
    assert.equal(twice.rows.length, 2);
  });
});

describe("«Favorito con valor» (en prueba) del corte", () => {
  it("guarda el favorito con la corrección de favoritos, una vez por partido, aparte de «Valor del día»", () => {
    const got = run([match("f", { "1X2": favorite }), match("f", { "1X2": favorite })]);
    assert.deepEqual(got.fresh, []);
    assert.equal(got.favorites.length, 1);
    const [fav] = got.favorites;
    assert.equal(Object.keys(fav).join(","), "matchId,home,away,competition,kickoff,market,outcomeIndex,prob,probConsensus,house,odds,ev,minOdds,readAt,savedAt");
    assert.deepEqual(
      { ...fav, prob: 0, probConsensus: 0, ev: 0, minOdds: 0 },
      { matchId: "f", home: "Local f", away: "Visita f", competition: "SPAIN: LaLiga", kickoff: at(300), market: "1x2", outcomeIndex: 0, prob: 0, probConsensus: 0, house: "Stake", odds: 1.47, ev: 0, minOdds: 0, readAt: READ, savedAt: STARTED },
    );
    near(fav.prob as number, 0.7289177192099415);
  });

  it("no repite un partido ya guardado, y sin hora de lectura readAt es null", () => {
    assert.deepEqual(run([match("f", { "1X2": favorite })], { favoriteIds: ["f"] }).favorites, []);
    assert.equal(run([match("f", { "1X2": favorite }, { readAtBogota: undefined })]).favorites[0].readAt, null);
  });

  it("sin favorito de 65 % no hay favorito", () => {
    assert.deepEqual(run([match("a", { "1X2": plain })]).favorites, []);
  });
});
