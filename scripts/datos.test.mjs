// Pruebas de cómo se guardan los datos: node --test scripts/datos.test.mjs
//
// Nacieron de dos fallas del 7 dic 2026:
// 1. El corte de las 12:00 chocó con un cierre en data/valor-k.json, el paso de guardar falló sin avisar y el
//    corte se perdió. → Ningún workflow sube a git por su cuenta: todos usan scripts/guardar-datos.sh, y ese
//    script no pierde datos cuando dos jobs escriben el mismo archivo y falla en rojo si no puede subir.
// 2. scripts/regla-k.mjs reescribía data/valor-k.json desde cero y borraba stage. → Un script que lee un archivo
//    de data/ y lo vuelve a escribir parte de lo que leyó, salvo los archivos que se rehacen enteros a propósito.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const REPO = new URL("../", import.meta.url).pathname;
const GUARDAR = join(REPO, "scripts/guardar-datos.sh");

// ---------- 1. Workflows ----------

const workflows = readdirSync(join(REPO, ".github/workflows"))
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(REPO, ".github/workflows", name), "utf8") }));

test("ningún workflow hace commit o push por su cuenta: todos guardan con scripts/guardar-datos.sh", () => {
  for (const { name, text } of workflows) {
    const lines = text.split("\n").filter((line) => !line.trim().startsWith("#"));
    const raw = lines.filter((line) => /\bgit\s+(commit|push)\b/.test(line));
    assert.deepEqual(raw, [], `${name} sube a git sin scripts/guardar-datos.sh`);
  }
  assert.ok(workflows.some(({ text }) => text.includes("scripts/guardar-datos.sh")), "ningún workflow usa el script");
});

// ---------- 2. scripts/guardar-datos.sh ----------

function sh(cwd, command, env = {}) {
  const result = spawnSync("bash", ["-c", command], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "prueba",
      GIT_AUTHOR_EMAIL: "prueba@local",
      GIT_COMMITTER_NAME: "prueba",
      GIT_COMMITTER_EMAIL: "prueba@local",
      GITHUB_REF_NAME: "main",
      GUARDAR_ESPERA: "0",
      ...env,
    },
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

/** Un remoto con data/valor-k.json y data/otro.json, y dos copias (dos jobs) clonadas de él. */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "guardar-"));
  const ok = (cwd, command) => {
    const result = sh(cwd, command);
    assert.equal(result.code, 0, result.out);
  };
  ok(dir, "git init -q --bare -b main remoto.git && git clone -q remoto.git base 2>/dev/null");
  mkdirSync(join(dir, "base/data"));
  writeFileSync(join(dir, "base/data/valor-k.json"), '{\n "updatedAt": "0"\n}\n');
  writeFileSync(join(dir, "base/data/otro.json"), "base\n");
  ok(join(dir, "base"), "git add . && git commit -qm base && git push -q origin main");
  ok(dir, "git clone -q remoto.git cierre && git clone -q remoto.git corte");
  return { dir, ok, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const remote = (dir, path) => sh(dir, `git --git-dir=remoto.git show main:${path}`).out;

test("dos jobs escriben el mismo archivo: el segundo sube lo suyo sin perder nada y sale en verde", () => {
  const { dir, done } = setup();
  try {
    writeFileSync(join(dir, "cierre/data/valor-k.json"), '{\n "updatedAt": "cierre"\n}\n');
    assert.equal(sh(join(dir, "cierre"), `bash ${GUARDAR} cierre data/valor-k.json`).code, 0);

    writeFileSync(join(dir, "corte/data/valor-k.json"), '{\n "updatedAt": "corte"\n}\n');
    writeFileSync(join(dir, "corte/data/otro.json"), "corte\n");
    const corte = sh(join(dir, "corte"), `bash ${GUARDAR} corte data`);

    assert.equal(corte.code, 0, corte.out);
    assert.match(corte.out, /Datos guardados/);
    assert.equal(remote(dir, "data/otro.json"), "corte\n", "el corte perdió un archivo que nadie más tocó");
    assert.match(remote(dir, "data/valor-k.json"), /cierre/, "en el archivo que chocó debe quedar lo ya publicado");
  } finally {
    done();
  }
});

test("si el único cambio del job choca, sale en verde y el remoto queda como estaba", () => {
  const { dir, done } = setup();
  try {
    writeFileSync(join(dir, "cierre/data/valor-k.json"), '{\n "updatedAt": "cierre"\n}\n');
    assert.equal(sh(join(dir, "cierre"), `bash ${GUARDAR} cierre data/valor-k.json`).code, 0);
    writeFileSync(join(dir, "corte/data/valor-k.json"), '{\n "updatedAt": "corte"\n}\n');

    const corte = sh(join(dir, "corte"), `bash ${GUARDAR} corte data`);

    assert.equal(corte.code, 0, corte.out);
    assert.match(remote(dir, "data/valor-k.json"), /cierre/);
  } finally {
    done();
  }
});

test("si no puede subir, falla en rojo (no en verde como el 7 dic)", () => {
  const { dir, done } = setup();
  try {
    const hook = join(dir, "remoto.git/hooks/pre-receive");
    writeFileSync(hook, "#!/bin/sh\nexit 1\n");
    chmodSync(hook, 0o755);
    writeFileSync(join(dir, "corte/data/otro.json"), "corte\n");

    const corte = sh(join(dir, "corte"), `bash ${GUARDAR} corte data`);

    assert.notEqual(corte.code, 0, corte.out);
    assert.match(corte.out, /::error::/);
  } finally {
    done();
  }
});

test("sin cambios no hace commit y sale en verde", () => {
  const { dir, done } = setup();
  try {
    const corte = sh(join(dir, "corte"), `bash ${GUARDAR} corte data`);
    assert.equal(corte.code, 0, corte.out);
    assert.match(corte.out, /Sin cambios/);
  } finally {
    done();
  }
});

// ---------- 3. Quien reescribe un archivo conserva lo que leyó ----------

// Archivos que el corte rehace enteros a propósito en cada corrida (no guardan campos de otros).
const ENTEROS = {
  "sheets-yesterday.json": "fichas de ayer: se rehace cada corte",
  "evaluations.json": "evaluación del motor: se recalcula entera",
  "cut-coverage.json": "cobertura del corte en curso (y la falla fatal)",
  "diag-cuotas.json": "diagnóstico puntual (diag.yml)",
};

const READ = "(?:readJsonOptional|readJson|read)";
const quote = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Cada escritura a un archivo de data/ en un script: [archivo, lo que se escribe (variable o literal)]. */
function writesOf(src) {
  const found = [];
  for (const m of src.matchAll(/writeJson\(\s*"([\w.-]+)",\s*(?=([\s\S]{0,300}))/g)) found.push([m[1], m[2]]);
  for (const m of src.matchAll(/writeFileSync\(\s*new URL\("([\w.-]+)",\s*ROOT\),\s*(?:JSON\.stringify\(\s*)?(?=([\s\S]{0,300}))/g))
    found.push([m[1], m[2]]);
  return found;
}

/** null si la escritura parte de lo leído o el archivo se rehace entero a propósito; si no, la razón. */
function problemOf(src, file, arg) {
  const fromRead = new RegExp(`${READ}\\(\\s*"${quote(file)}"`);
  if (!fromRead.test(src) || file in ENTEROS) return null;
  const variable = arg.match(/^(\w+)\s*[),]/)?.[1];
  if (variable) {
    const assigned = new RegExp(`\\b${variable}\\s*=\\s*${READ}\\(\\s*"${quote(file)}"`);
    return assigned.test(src) ? null : `escribe ${variable}, que no sale de leer ${file}`;
  }
  return /^\{\s*(\/\/[^\n]*\n\s*)*\.\.\./.test(arg) ? null : `escribe un objeto nuevo sin ...lo leído`;
}

test("un script que lee un archivo de data/ y lo reescribe parte de lo que leyó (no borra campos como stage)", () => {
  const scripts = readdirSync(join(REPO, "scripts")).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs"));
  const problems = [];
  let checked = 0;
  for (const name of scripts) {
    const src = readFileSync(join(REPO, "scripts", name), "utf8");
    for (const [file, arg] of writesOf(src)) {
      checked += 1;
      const problem = problemOf(src, file, arg);
      if (problem) problems.push(`${name} → ${file}: ${problem}`);
    }
  }
  assert.ok(checked >= 20, `solo encontró ${checked} escrituras: el patrón de búsqueda dejó de servir`);
  assert.deepEqual(problems, []);
});

test("la revisión detecta el error del 7 dic (regla-k.mjs sin ...file) y acepta la versión corregida", () => {
  const bad = 'const file = read("valor-k.json", {});\nwriteFileSync(new URL("valor-k.json", ROOT), JSON.stringify({ rule: "x", picks }))';
  const good = 'const file = read("valor-k.json", {});\nwriteFileSync(new URL("valor-k.json", ROOT), JSON.stringify({\n // nota\n ...file, rule: "x" }))';
  const [[file, badArg]] = writesOf(bad);
  const [[, goodArg]] = writesOf(good);
  assert.match(problemOf(bad, file, badArg), /sin \.\.\.lo leído/);
  assert.equal(problemOf(good, file, goodArg), null);
  const fresh = 'const old = readJsonOptional("x.json", {});\nconst out = build();\nwriteJson("x.json", out);';
  const [[xFile, xArg]] = writesOf(fresh);
  assert.match(problemOf(fresh, xFile, xArg), /no sale de leer/);
});
