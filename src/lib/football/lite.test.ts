import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clockOf, finalScore, liteMargin, parseLite, statusOf } from "./lite";

/* Lector de la versión Lite de Flashscore (m.flashscore.co) que usa el corte: agenda, resultados y cuotas de Wplay.
 * Las pruebas usan trozos de HTML con la forma de la página. */

const page = (body: string) => `<html><div id="score-data">${body}</div></html>`;
const match = (id: string, clock: string, teams: string, klass: string, score: string, extra = "", live = false) =>
  `<span${live ? ' class="live"' : ""}>${clock}</span>${teams}<a href="/partido/${id}/?x=1" class="${klass}">${score}</a>${extra}<br>`;
const odds = (a: string, b: string, c: string) => `<span class="mobi-odds">[<a>${a}</a>|<a>${b}</a>|<a>${c}</a>]</span>`;

describe("parseLite: filas de partidos por liga", () => {
  it("lee liga, hora, equipos, id, clase, marcador y cuotas", () => {
    const html = page(`<h4>ESPAÑA: LaLiga<span>x</span></h4>${match("abc123", "15:00", "Betis - Sevilla", "sched", "-:-", odds("2.10", "3.30", "3.50"))}${match("def456", "<b>FT</b>", "Real  Madrid - Getafe", "fin x", "2&nbsp;-&nbsp;1")}`);
    assert.deepEqual(parseLite(html), [
      { league: "ESPAÑA: LaLiga", clock: "15:00", home: "Betis", away: "Sevilla", id: "abc123", klass: "sched", score: "-:-", suspended: false, odds: [2.1, 3.3, 3.5] },
      { league: "ESPAÑA: LaLiga", clock: "FT", home: "Real Madrid", away: "Getafe", id: "def456", klass: "fin", score: "2 - 1", suspended: false, odds: null },
    ]);
  });

  it("la caja de cuotas solo se busca hasta el partido siguiente (error del 13 oct 2026)", () => {
    const html = page(`<h4>A: B</h4>${match("one", "10:00", "A - B", "sched", "-:-")}${match("two", "11:00", "C - D", "sched", "-:-", odds("1.50", "4.00", "6.00"))}`);
    const [one, two] = parseLite(html);
    assert.equal(one.odds, null);
    assert.deepEqual(two.odds, [1.5, 4, 6]);
  });

  it("suspendido por la hora o por la clase canceled; sin « - » no es partido; menos de 3 cuotas, sin cuotas", () => {
    const html = page(
      `<h4>A: B</h4>${match("s1", "10:00 Suspendido", "A - B", "sched", "-:-")}${match("s2", "10:00", "C - D", "canceled", "-:-")}${match("x", "10:00", "Solo", "sched", "-:-")}${match("t", "10:00", "E - F", "sched", "-:-", '<span class="mobi-odds">[<a>2.00</a>|<a>3.00</a>]</span>')}`,
    );
    const rows = parseLite(html);
    assert.deepEqual(
      rows.map((r) => [r.id, r.suspended, r.odds]),
      [
        ["s1", true, null],
        ["s2", true, null],
        ["t", false, null],
      ],
    );
  });

  it("sin score-data o liga sin cierre de encabezado: nada", () => {
    assert.deepEqual(parseLite("<html></html>"), []);
    assert.deepEqual(parseLite(page(`<h4>sin cierre ${match("a", "10:00", "A - B", "sched", "-:-")}`)), []);
  });

  it("una liga con el encabezado vacío se lee igual, con nombre vacío", () => {
    const rows = parseLite(page(`<h4></h4>${match("e", "10:00", "A - B", "sched", "-:-")}`));
    assert.deepEqual(rows.map((r) => [r.league, r.id]), [["", "e"]]);
  });

  it("marca en vivo", () => {
    const [row] = parseLite(page(`<h4>A: B</h4>${match("l", "45'", "A - B", "live", "1-0", "", true)}`));
    assert.equal(row.klass, "live");
    assert.equal(row.clock, "45'");
  });
});

const row = (over: Partial<ReturnType<typeof parseLite>[number]>) => ({ league: "A", clock: "15:00", home: "A", away: "B", id: "x", klass: "sched", score: "-:-", suspended: false, odds: null, ...over });

describe("marcador final, hora y estado de una fila", () => {
  it("marcador solo si terminó y no se suspendió", () => {
    assert.deepEqual(finalScore(row({ klass: "fin", score: "2 - 1" })), [2, 1]);
    assert.equal(finalScore(row({ klass: "fin", score: "2 - 1", suspended: true })), null);
    assert.equal(finalScore(row({ klass: "live", score: "2-1" })), null);
    assert.equal(finalScore(row({ klass: "fin", score: "-:-" })), null);
    assert.equal(finalScore(null), null);
  });

  it("hora HH:MM o nada", () => {
    assert.equal(clockOf(row({ clock: "15:00 Aplazado" })), "15:00");
    assert.equal(clockOf(row({ clock: "45'" })), null);
  });

  it("estado", () => {
    assert.equal(statusOf(row({ suspended: true, klass: "fin", score: "1-0" })), "cancelado");
    assert.equal(statusOf(row({ klass: "fin", score: "1-0" })), "finalizado");
    assert.equal(statusOf(row({ klass: "live" })), "en-juego");
    assert.equal(statusOf(row({ klass: "fin", score: "-:-" })), "por-jugar");
    assert.equal(statusOf(row({})), "por-jugar");
  });

  it("margen de la cuota 1X2", () => {
    assert.ok(Math.abs(liteMargin([2, 4, 4]) - 0) < 1e-12);
    assert.ok(Math.abs(liteMargin([1.9, 3.4, 4]) - (1 / 1.9 + 1 / 3.4 + 1 / 4 - 1)) < 1e-12);
  });
});
