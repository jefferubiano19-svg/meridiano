#!/usr/bin/env bash
# Compuerta de calidad ub-mode para el núcleo del dinero de Meridiano (ver AGENTS.md → «Disciplina de código»).
#   1. Pruebas del núcleo (npm run test:football).
#   2. Cobertura LCOV de Node (npm run coverage).
#   3. crapper: ninguna función del núcleo con CRAP ≥ 10.
#   4. dryer: ningún par de funciones del núcleo con parecido ≥ 0,8.
# Mutación (lenta, a mano): npm run calidad:mutacion
# Las herramientas (github.com/unclebob/crapper, dryer, mutator) se clonan en .tools/ en el commit fijado abajo.
set -euo pipefail

cd "$(dirname "$0")/.."
TOOLS="${CALIDAD_TOOLS:-.tools}"
CORE=(
  src/lib/football/mercados.ts
  src/lib/football/numeros.ts
  src/lib/football/valor.ts
  src/lib/football/review.ts
  src/lib/football/regla-k.ts
  src/lib/football/regla-k-page.ts
  src/lib/football/pinnacle.ts
  src/lib/football/etapas.ts
  src/lib/football/cierres.ts
  src/lib/store/mis-apuestas.ts
  src/lib/share.ts
  # Lógica de las páginas (bloque 6, 6 dic 2026): las páginas solo muestran.
  src/lib/football/valor-page.ts
  src/lib/football/apuesta.ts
  src/lib/football/texto.ts
  src/lib/football/ficha.ts
  src/lib/football/combo-page.ts
  src/lib/football/rival-page.ts
  src/lib/football/cuota-minima.ts
  src/lib/football/seis.ts
  src/lib/football/agenda-page.ts
  src/lib/football/modelo-page.ts
  src/lib/football/buscar-page.ts
  src/lib/football/cargar-page.ts
  src/lib/football/ligas-page.ts
  src/lib/football/riesgo-page.ts
  src/lib/store/mis-apuestas-resumen.ts
  # Corte y cierre (bloques 3 y 4) y motor (bloque 5), 6 dic 2026.
  src/lib/football/cierre-plan.ts
  src/lib/football/valor-dia.ts
  src/lib/football/lite.ts
  src/lib/football/corte-agenda.ts
  src/lib/football/corte-cuotas.ts
  src/lib/football/corte-marcas.ts
  src/lib/football/corte-predicciones.ts
  src/lib/football/model.ts
  src/lib/football/fixture-goals.ts
  src/lib/football/engine.ts
  src/lib/football/score-cells.ts
  src/lib/football/recent-math.ts
  src/lib/football/publish.ts
  src/lib/football/dixon.ts
  # Niveles B y C (bloque 7, 6 dic 2026): ratings globales, historial de cada equipo y la cadena A → B → C.
  src/lib/football/ratings.ts
  src/lib/football/historial.ts
  src/lib/football/recent.ts
)
# Revisadas por duplicados junto con el núcleo.
DRY_ALSO=()

declare -A PIN=(
  [crapper]=c757ec79a6c15dc815238bbd9c2f4601eb54d3cc
  [dryer]=66ff6d21a42c04afcad89c78a80066176d1294b0
  [mutator]=29afb427129b6bf03699286966fc55ec8a4830d7
)

tool() {
  local name="$1"
  if [ ! -x "$TOOLS/$name/$name" ]; then
    mkdir -p "$TOOLS"
    git clone -q "https://github.com/unclebob/$name" "$TOOLS/$name"
    git -C "$TOOLS/$name" checkout -q "${PIN[$name]}"
  fi
  # Versiones fijas del lector de código: tree-sitter-language-pack 1.26 quitó `download` y rompe las herramientas
  # (falló la compuerta del 6 dic 2026). Se instalan antes del primer uso, que si no instala las más nuevas.
  if [ ! -x "$TOOLS/$name/.venv/bin/python" ]; then
    python3 -m venv "$TOOLS/$name/.venv"
    "$TOOLS/$name/.venv/bin/pip" install -q tree-sitter==0.26.1 tree-sitter-language-pack==1.25.2 -e "$TOOLS/$name" >&2
  fi
  echo "$TOOLS/$name/$name"
}

if [ "${1:-}" = "mutacion" ]; then
  tool crapper >/dev/null
  npm run -s coverage
  for file in "${CORE[@]}"; do
    "$(tool mutator)" --use-existing-coverage --test-command "npm run -s test:football" --max-workers 4 "$file"
  done
  exit 0
fi

echo "== Pruebas del núcleo"
npm run -s test:football

echo "== Cobertura"
npm run -s coverage

echo "== CRAP < 10"
"$(tool crapper)" --use-existing-coverage --threshold 9.99 "${CORE[@]}" | sed -n '/^Function/,$p'

echo "== Duplicados < 0,8"
report="$("$(tool dryer)" --threshold 0.8 "${CORE[@]}" "${DRY_ALSO[@]}" 2>&1)"
echo "$report" | tail -20
if ! grep -q "No duplicate candidates found." <<<"$report"; then
  echo "dryer encontró duplicados (umbral 0,8)" >&2
  exit 3
fi

echo "Compuerta de calidad: bien."
