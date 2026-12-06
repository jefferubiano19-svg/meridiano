import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  closingTargets,
  doubleMatchIds,
  goodRead,
  hourValue,
  keepRecent,
  mergeRetry,
  missingClosings,
  pickKey,
  recordReadings,
  refreshTargets,
  retryCounts,
  runRows,
  scanTargets,
} from "./cierre-plan";

/* Pruebas de las decisiones del cierre de cada hora (scripts/corte.mjs → cierre): qué partidos se leen, qué se guarda
 * de cada lectura, qué selecciones nuevas se registran y qué avisos «ya no tiene valor» se mandan. Se escriben con
 * los datos como los ve el cierre (selecciones guardadas, filas de la agenda, lecturas del navegador). */

const NOW = Date.parse("2026-11-22T17:00:00-05:00");
const MIN = 60 * 1000;
/** Hora de inicio en Bogotá a `minutes` minutos de NOW. */
const at = (minutes: number) => {
  const d = new Date(NOW + minutes * MIN - 5 * 3600 * 1000);
  return `${d.toISOString().slice(0, 19)}-05:00`;
};
const pick = (matchId: string, minutes: number, extra: Record<string, unknown> = {}) => ({
  matchId,
  kickoff: at(minutes),
  home: `Local ${matchId}`,
  away: `Visita ${matchId}`,
  outcomeIndex: 0,
  prob: 0.5,
  house: "Betano",
  odds: 2.2,
  ...extra,
});

describe("objetivos de cierre: marcas y selecciones que empiezan entre 10 y 130 min", () => {
  it("toma las que empiezan en la ventana y deja fuera las de antes y después", () => {
    const got = closingTargets([pick("a", 9), pick("b", 11), pick("c", 130)], [pick("d", 131), pick("e", 60)], NOW);
    assert.deepEqual(
      got.map((t) => t.matchId),
      ["b", "c", "e"],
    );
  });

  it("10 min justos ya no se cierran (cuota casi en vivo)", () => {
    assert.deepEqual(closingTargets([pick("a", 10)], [], NOW), []);
  });

  it("solo 1X2, doble oportunidad y empate no válido; una por partido, con la última selección del partido", () => {
    const got = closingTargets(
      [pick("a", 30, { market: "mas-menos" }), pick("b", 30, { market: "ambos" })],
      [pick("c", 30, { market: "dc", house: "Wplay" }), pick("c", 30, { market: "dnb", house: "Bwin" }), pick("d", 40, { market: "1x2" })],
      NOW,
    );
    assert.deepEqual(
      got.map((t) => [t.matchId, t.house]),
      [
        ["c", "Bwin"],
        ["d", "Betano"],
      ],
    );
  });

  it("sin hora de inicio no entra", () => {
    assert.deepEqual(closingTargets([{ matchId: "x", kickoff: "" }], [], NOW), []);
  });
});

describe("cuota vigente: selecciones que empiezan entre 130 min y 24 h", () => {
  it("las más próximas primero, una por partido, sin las que ya se cierran", () => {
    const got = refreshTargets([pick("a", 600), pick("b", 200), pick("a", 600, { outcomeIndex: 2 }), pick("c", 180), pick("d", 130), pick("e", 24 * 60 + 1)], new Set(["c"]), NOW);
    assert.deepEqual(
      got.map((p) => [p.matchId, p.outcomeIndex]),
      [
        ["b", 0],
        ["a", 2],
      ],
    );
  });

  it("24 h justas entran; 15 como máximo", () => {
    const many = Array.from({ length: 20 }, (_, i) => pick(`m${String(i).padStart(2, "0")}`, 200 + i));
    const got = refreshTargets([...many, pick("z", 24 * 60)], new Set(), NOW);
    assert.equal(got.length, 15);
    assert.equal(got[0].matchId, "m00");
    assert.equal(got[14].matchId, "m14");
    assert.equal(refreshTargets([pick("z", 24 * 60)], new Set(), NOW)[0].matchId, "z");
  });
});

const book = (house: string, cells = 3, withdrawn = false) => ({ house, cells: Array.from({ length: cells }, () => ({ text: "2.00", withdrawn })) });
const colombian3 = [book("Betano.co"), book("Wplay.co"), book("bwin.co")];
const row = (id: string, minutes: number, status = "por-jugar") => [id, at(minutes), "SPAIN: LaLiga", `Local ${id}`, `Visita ${id}`, status];

describe("búsqueda de valor: partidos con 3+ casas colombianas que empiezan entre 130 min y 6 h", () => {
  const agenda = new Map([row("a", 200), row("b", 300), row("c", 140), row("d", 100), row("e", 6 * 60 + 1), row("f", 200, "en-juego"), row("g", 250), row("h", 6 * 60), row("i", 130)].map((r) => [r[0], r]));

  it("primero los que llevan más tiempo sin leerse; a igual lectura, los más próximos", () => {
    const combo = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, markets: { "1X2": colombian3 } }));
    const previous = { a: { readAt: "2026-11-22T15:00:00-05:00" }, c: { readAt: "2026-11-22T16:00:00-05:00" } };
    const got = scanTargets(combo, agenda, previous, new Set(), NOW);
    assert.deepEqual(got, [
      { matchId: "b", kickoff: at(300) },
      { matchId: "a", kickoff: at(200) },
      { matchId: "c", kickoff: at(140) },
    ]);
  });

  it("6 h justas entran; no se repiten los que ya se leen; 25 como máximo", () => {
    const combo = ["h", "a", "g", "i"].map((id) => ({ id, markets: { "1X2": colombian3 } }));
    assert.deepEqual(
      scanTargets(combo, agenda, {}, new Set(["a"]), NOW).map((t) => t.matchId),
      ["g", "h"],
    );
    const big = new Map(Array.from({ length: 30 }, (_, i) => row(`x${String(i).padStart(2, "0")}`, 140 + i)).map((r) => [r[0], r]));
    const many = [...big.keys()].map((id) => ({ id, markets: { "1X2": colombian3 } }));
    const got = scanTargets(many, big, {}, new Set(), NOW);
    assert.equal(got.length, 25);
    assert.equal(got[24].matchId, "x24");
  });

  it("no cuentan casas extranjeras, filas incompletas ni cuotas retiradas", () => {
    const thin = [
      { id: "a", markets: { "1X2": [book("Betano.co"), book("Wplay.co"), book("bet365.us")] } },
      { id: "b", markets: { "1X2": [book("Betano.co"), book("Wplay.co"), book("bwin.co", 2)] } },
      { id: "c", markets: { "1X2": [book("Betano.co"), book("Wplay.co"), book("bwin.co", 3, true)] } },
      { id: "g", markets: {} },
      { id: "h" },
      { id: "zz", markets: { "1X2": colombian3 } },
    ];
    assert.deepEqual(scanTargets(thin, agenda, {}, new Set(), NOW), []);
  });
});

describe("mercados dobles en la lectura", () => {
  it("los partidos con selección de doble oportunidad o empate no válido", () => {
    const ids = doubleMatchIds([pick("a", 0, { market: "dc" }), pick("b", 0, { market: "dnb" }), pick("c", 0), pick("d", 0, { market: "1x2" })]);
    assert.deepEqual([...ids], ["a", "b"]);
  });
});

/** Libro como lo devuelve el lector de cuotas del corte. */
const read = (bookName: string, odds: number[], market = "1x2", struck = false) => ({ book: bookName, market, odds, struck });

describe("lectura buena y reintentos del cierre", () => {
  it("buena con 3 casas colombianas con 1X2 vigente", () => {
    assert.equal(goodRead({ id: "x", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bwin.co", [2, 3, 4])] }), true);
    assert.equal(goodRead({ id: "x", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bet365.us", [2, 3, 4])] }), false);
    assert.equal(goodRead({ id: "x", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bwin.co", [2, 3, 4], "1x2", true)] }), false);
    assert.equal(goodRead({ id: "x", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bwin.co", [1.3, 1.2, 1.5], "dc")] }), false);
    assert.equal(goodRead({ id: "x", failed: "navegador no disponible" }), false);
    assert.equal(goodRead(undefined), false);
  });

  it("se reintentan solo los cierres sin 3 casas, y la lectura nueva reemplaza a la vieja", () => {
    const good = { id: "a", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bwin.co", [2, 3, 4])] };
    const bad = { id: "b", books: [] };
    const targets = [pick("a", 30), pick("b", 30), pick("c", 30)];
    const missing = missingClosings(targets, [good, bad, { id: "v", books: [] }]);
    assert.deepEqual(
      missing.map((t) => t.matchId),
      ["b", "c"],
    );
    const again = [{ id: "b", books: good.books }];
    assert.deepEqual(mergeRetry([good, bad, { id: "v", books: [] }], missing, again), [good, { id: "v", books: [] }, ...again]);
  });
});

describe("archivos con fecha de partido", () => {
  it("quedan las filas desde la fecha dada; sin archivo, vacío", () => {
    const rows = { a: { kickoff: "2026-11-20T10:00:00-05:00" }, b: { kickoff: "2026-11-22T10:00:00-05:00" }, c: {}, d: null, e: { kickoff: "2026-11-21T00:00:00-05:00" } };
    assert.deepEqual(keepRecent(rows as unknown as Record<string, { kickoff?: string }>, Date.parse("2026-11-21T00:00:00-05:00")), { b: rows.b, e: rows.e });
    assert.deepEqual(keepRecent(undefined, 0), {});
  });
});

describe("qué se guarda de cada lectura (vigentes.json y cierres.json)", () => {
  const started = "2026-11-22T17:00:00-05:00";

  it("vigentes: 1X2 de casas colombianas y, si hay, doble oportunidad y empate no válido; cierres: solo los partidos en cierre", () => {
    const rows = [
      {
        id: "a",
        kickoff: at(30),
        books: [read("Betano.co", [2, 3, 4]), read("bet365.us", [2.1, 3, 4]), read("Wplay.co", [2, 3, 4], "1x2", true), read("bwin.co", [2, 3]), read("Betano.co", [1.2, 1.3, 1.9], "dc")],
      },
      { id: "b", kickoff: at(300), books: [read("Wplay.co", [2.5, 3.1, 2.9]), read("Wplay.co", [1.3, 3.4], "dnb"), read("bwin.co", [1.3, 3.4], "dnb", true)] },
      { id: "c", kickoff: at(300), books: [read("bet365.us", [2, 3, 4])] },
      { id: "d", kickoff: at(300), failed: "navegador no disponible" },
    ];
    const old = { z: { kickoff: at(-60), readAt: "viejo", books: [] }, b: { kickoff: at(300), readAt: "viejo", books: [] } };
    const got = recordReadings(old, {}, rows, new Set(["a"]), started);
    assert.deepEqual(Object.keys(got.vigentes), ["z", "b", "a"]);
    assert.deepEqual(got.vigentes.a, {
      kickoff: at(30),
      readAt: started,
      books: [{ house: "Betano.co", odds: [2, 3, 4] }],
      double: { dc: [{ house: "Betano.co", odds: [1.2, 1.3, 1.9] }], dnb: [] },
    });
    assert.deepEqual(got.vigentes.b, {
      kickoff: at(300),
      readAt: started,
      books: [{ house: "Wplay.co", odds: [2.5, 3.1, 2.9] }],
      double: { dc: [], dnb: [{ house: "Wplay.co", odds: [1.3, 3.4] }] },
    });
    assert.deepEqual(got.cierres, { a: { kickoff: at(30), readAt: started, books: [{ house: "Betano.co", odds: [2, 3, 4] }] } });
    assert.equal(got.saved, 1);
    assert.equal(got.refreshed, 2);
    assert.equal(old.b.readAt, "viejo");
  });

  it("con una de doble oportunidad y una de empate no válido guarda las dos", () => {
    const books = [read("Betano.co", [2, 3, 4]), read("Betano.co", [1.2, 1.3, 1.9], "dc"), read("Betano.co", [1.3, 3.4], "dnb")];
    const got = recordReadings({}, {}, [{ id: "a", kickoff: at(30), books }], new Set(), started);
    assert.deepEqual((got.vigentes.a as { double: unknown }).double, { dc: [{ house: "Betano.co", odds: [1.2, 1.3, 1.9] }], dnb: [{ house: "Betano.co", odds: [1.3, 3.4] }] });
  });

  it("sin dobles no escribe el campo double", () => {
    const got = recordReadings({}, {}, [{ id: "a", kickoff: at(30), books: [read("Betano.co", [2, 3, 4])] }], new Set(), started);
    assert.equal("double" in (got.vigentes.a as object), false);
  });
});

describe("registro de cada lectura en cierres.json (lastRun)", () => {
  it("una fila por partido con sus casas y si se reintentó", () => {
    const rows = runRows([
      { id: "a", books: [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3.1, 4], "1x2", true)] },
      { id: "b", failed: "timeout", noOddsTab: true, retried: true },
    ]);
    assert.deepEqual(rows, [
      { id: "a", failed: null, noOddsTab: false, books: ["Betano.co:1x2:2/3/4", "Wplay.co:1x2:2/3.1/4x"] },
      { id: "b", failed: "timeout", noOddsTab: true, retried: true, books: [] },
    ]);
  });

  it("una falla sin mensaje queda como texto vacío (no como «sin falla»)", () => {
    assert.equal(runRows([{ id: "a", failed: "" }])[0].failed, "");
  });

  it("cuántas se releyeron y cuántas de esas quedaron con 3 casas", () => {
    const three = [read("Betano.co", [2, 3, 4]), read("Wplay.co", [2, 3, 4]), read("bwin.co", [2, 3, 4])];
    const counts = retryCounts([{ id: "a", books: three }, { id: "b", retried: true, books: three }, { id: "c", retried: true, books: [] }]);
    assert.deepEqual(counts, { retried: 2, retriedOk: 1 });
    assert.deepEqual(Object.keys(counts), ["retried", "retriedOk"]);
  });
});

describe("clave de una selección", () => {
  it("1X2 sin mercado; dobles con mercado", () => {
    assert.equal(pickKey({ matchId: "a", outcomeIndex: 2 }), "a|2");
    assert.equal(pickKey({ matchId: "a", market: "1x2", outcomeIndex: 2 }), "a|2");
    assert.equal(pickKey({ matchId: "a", market: "dc", outcomeIndex: 0 }), "a|dc|0");
  });
});

/* «Valor del día» con la lectura de esta hora. Cuatro casas: la mejor cuota del local (Stake 1,95) da +4,8 % contra
 * el consenso (53,7 %); la mínima del local es 1,917. Sin Stake, la mejor es 1,80, debajo de la mínima de ahora. */
const fourHouses = [
  read("Betano.co", [1.8, 3.6, 4.6]),
  read("Wplay.co", [1.75, 3.7, 4.8]),
  read("bwin.co", [1.78, 3.5, 4.7]),
  read("Stake.latam", [1.95, 3.4, 4.2]),
];
const threeHouses = fourHouses.slice(0, 3);
const STARTED = "2026-11-22T17:00:00-05:00";
const agendaOf = (...ids: string[]) => new Map(ids.map((id) => [id, [id, at(300), "SPAIN: LaLiga", `Local ${id}`, `Visita ${id}`, "por-jugar"]]));
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} no es ${expected}`);
const value = (over: Partial<Parameters<typeof hourValue>[0]>) =>
  hourValue({
    read: [],
    registered: [],
    agenda: agendaOf("a"),
    closingIds: new Set(),
    lost: {},
    now: NOW,
    readNow: NOW,
    started: STARTED,
    ...over,
  });

describe("selecciones nuevas de la búsqueda de cada hora", () => {
  it("registra la selección con los datos de la agenda y la casa sin dominio", () => {
    const got = value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }] });
    assert.equal(got.fresh.length, 1);
    const [fresh] = got.fresh;
    assert.deepEqual(
      { ...fresh, prob: undefined, ev: undefined },
      { matchId: "a", home: "Local a", away: "Visita a", competition: "SPAIN: LaLiga", kickoff: at(300), outcomeIndex: 0, prob: undefined, house: "Stake", odds: 1.95, ev: undefined },
    );
    near(fresh.prob, 0.5373720312656305);
    near(fresh.ev, 0.047875460967979455);
    assert.deepEqual(got.hourRows, [{ ...fresh, readAt: STARTED, savedAt: STARTED, rule: "v2", source: "hora" }]);
    assert.deepEqual(got.lost, []);
  });

  // Desde el 6 dic 2026 la doble oportunidad no entra en «Valor del día»: Betano 1,33 en 1X daría +7 % y no se registra.
  it("empate no válido con el consenso 1X2 de la misma lectura, con mercado y probabilidad de empate; doble oportunidad no", () => {
    const dc = [read("Betano.co", [1.33, 1.2, 1.3], "dc"), read("Wplay.co", [1.25, 1.2, 1.3], "dc"), read("bwin.co", [1.22, 1.2, 1.3], "dc")];
    const dnb = [read("Betano.co", [1.45, 3.2], "dnb"), read("Wplay.co", [1.3, 3], "dnb"), read("bwin.co", [1.32, 3.1], "dnb")];
    const got = value({ read: [{ id: "a", kickoff: at(300), books: [...fourHouses, ...dc, ...dnb] }] });
    assert.deepEqual(
      got.fresh.map((p) => [p.market ?? "1x2", p.outcomeIndex, p.house, p.odds]),
      [
        ["1x2", 0, "Stake", 1.95],
        ["dnb", 0, "Betano", 1.45],
      ],
    );
    near(got.fresh[1].pDraw as number, 0.2641603103461049);
    assert.equal(Object.keys(got.fresh[1]).join(","), "matchId,home,away,competition,kickoff,market,pDraw,outcomeIndex,prob,house,odds,ev");
  });

  it("no registra lo ya registrado, ni dos veces en la misma vuelta", () => {
    const again = value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], registered: [{ matchId: "a", kickoff: at(300), outcomeIndex: 0, rule: "v1" }] });
    assert.deepEqual(again.fresh, []);
    const twice = value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }, { id: "a", kickoff: at(300), books: fourHouses }] });
    assert.equal(twice.fresh.length, 1);
  });

  it("no registra en la ventana de cierre, en partidos de cierre ni sin fila en la agenda", () => {
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(130), books: fourHouses }] }).fresh, []);
    assert.equal(value({ read: [{ id: "a", kickoff: at(131), books: fourHouses }] }).fresh.length, 1);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], closingIds: new Set(["a"]) }).fresh, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], agenda: agendaOf("b") }).fresh, []);
  });

  it("nada sin 3 casas colombianas vigentes, ni con el partido por empezar", () => {
    const foreign = [...threeHouses.slice(0, 2), read("bet365.us", [1.95, 3.4, 4.2])];
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: foreign }] }).fresh, []);
    const struck = [...threeHouses.slice(0, 2), read("Stake.latam", [1.95, 3.4, 4.2], "1x2", true)];
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: struck }] }).fresh, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], readNow: NOW + 291 * MIN }).fresh, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: [...threeHouses.slice(0, 2), read("Stake.latam", [1, 3.4, 4.2])] }] }).fresh, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], readNow: NOW + 290 * MIN }).fresh, []);
    assert.equal(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], readNow: NOW + 289 * MIN }).fresh.length, 1);
  });

  it("una casa con margen imposible deja sin consenso (aunque haya mejor cuota): ni nuevas ni avisos", () => {
    const books = [...threeHouses.slice(0, 2), read("Stake.latam", [1.5, 2.5, 3])];
    const got = value({ read: [{ id: "a", kickoff: at(300), books }], registered: [pick("a", 300, { rule: "v2" })] });
    assert.deepEqual([got.fresh, got.lost], [[], []]);
  });
});

describe("aviso «ya no tiene valor»", () => {
  const registeredHome = pick("a", 300, { rule: "v2", house: "Stake", odds: 1.95 });

  it("avisa una selección v2 cuya mejor cuota de ahora quedó debajo de la mínima de ahora", () => {
    const got = value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [registeredHome], closingIds: new Set(["a"]) });
    assert.equal(got.lost.length, 1);
    const [lost] = got.lost;
    assert.equal(lost.nowHouse, "Betano");
    assert.equal(lost.nowOdds, 1.8);
    assert.equal(lost.market, "1x2");
    assert.equal(lost.readAt, STARTED);
    assert.equal(lost.house, "Stake");
    assert.ok(lost.nowMin > 1.805, `mínima ${lost.nowMin}`);
    assert.deepEqual(Object.keys(got.lostMarks), ["a|0"]);
    assert.deepEqual(got.lostMarks["a|0"], { kickoff: at(300), at: STARTED, odds: 1.8, minOdds: Number(lost.nowMin.toFixed(3)) });
  });

  it("no avisa si sigue con valor, si ya se avisó, si no es v2 o si es de otro partido", () => {
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: fourHouses }], registered: [registeredHome] }).lost, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [registeredHome], lost: { "a|0": { kickoff: at(300) } } }).lost, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [{ ...registeredHome, rule: undefined }] }).lost, []);
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [{ ...registeredHome, matchId: "b" }] }).lost, []);
  });

  it("a igual cuota, la mejor es la de la primera casa leída", () => {
    const tied = [read("Betano.co", [1.8, 3.6, 4.6]), read("Wplay.co", [1.8, 3.7, 4.8]), read("bwin.co", [1.78, 3.5, 4.7])];
    const [lost] = value({ read: [{ id: "a", kickoff: at(300), books: tied }], registered: [registeredHome] }).lost;
    assert.equal(lost.nowHouse, "Betano");
  });

  it("una sola vez aunque la selección esté dos veces en el registro", () => {
    const got = value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [registeredHome, registeredHome] });
    assert.equal(got.lost.length, 1);
  });

  it("la mínima se compara redondeada a 2 decimales: 1,90 contra 1,9038 sigue con valor; 1,89 no", () => {
    // Cinco casas: BetPlay paga la mejor cuota del local y queda en un extremo, así la mediana (la mínima) no cambia.
    const four = [...threeHouses, read("Stake.latam", [1.76, 3.6, 4.7])];
    const withBetplay = (home: number) => value({ read: [{ id: "a", kickoff: at(300), books: [...four, read("BetPlay", [home, 3.4, 4.2])] }], registered: [registeredHome] }).lost;
    assert.deepEqual(withBetplay(1.9), []);
    const [lost] = withBetplay(1.89);
    assert.equal(lost.nowHouse, "BetPlay");
    near(lost.nowMin, 1.903837064855885);
  });

  it("doble oportunidad y empate no válido: con la cuota de ese mercado y sin aviso si no se leyó", () => {
    const dcPick = pick("a", 300, { rule: "v2", market: "dc", outcomeIndex: 0, house: "Betano", odds: 1.33 });
    const dnbPick = pick("a", 300, { rule: "v2", market: "dnb", outcomeIndex: 2, house: "Betano", odds: 3.6, pDraw: 0.26 });
    const dnbHome = pick("a", 300, { rule: "v2", market: "dnb", outcomeIndex: 0, house: "Betano", odds: 1.4, pDraw: 0.26 });
    assert.deepEqual(value({ read: [{ id: "a", kickoff: at(300), books: threeHouses }], registered: [dcPick, dnbPick] }).lost, []);
    const books = [
      ...threeHouses,
      read("Betano.co", [1.2, 1.2, 1.3], "dc"),
      read("Wplay.co", [1.21, 1.2, 1.3], "dc"),
      read("Betano.co", [1.3, 3.0], "dnb"),
      read("Wplay.co", [1.32, 3.1], "dnb"),
    ];
    const got = value({ read: [{ id: "a", kickoff: at(300), books }], registered: [dcPick, dnbPick, dnbHome], closingIds: new Set(["a"]) });
    assert.deepEqual(
      got.lost.map((l) => [l.market, l.nowHouse, l.nowOdds]),
      [
        ["dc", "Wplay", 1.21],
        ["dnb", "Wplay", 3.1],
        ["dnb", "Wplay", 1.32],
      ],
    );
    assert.deepEqual(Object.keys(got.lostMarks), ["a|dc|0", "a|dnb|2", "a|dnb|0"]);
  });

  it("si todas las casas pagan 1,00 en ese mercado, ya no tiene valor (se avisa con 1,00)", () => {
    const dnbHome = pick("a", 300, { rule: "v2", market: "dnb", outcomeIndex: 0, house: "Betano", odds: 1.4, pDraw: 0.26 });
    const books = [...threeHouses, read("Betano.co", [1, 3.0], "dnb"), read("Wplay.co", [1, 3.1], "dnb")];
    const got = value({ read: [{ id: "a", kickoff: at(300), books }], registered: [dnbHome] });
    assert.deepEqual(
      got.lost.map((l) => [l.market, l.nowHouse, l.nowOdds]),
      [["dnb", "Betano", 1]],
    );
  });
});
