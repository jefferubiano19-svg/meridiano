#!/usr/bin/env bash
# Guarda en la rama los datos que escribió un job (corte o cierre) sin perderlos
# cuando otro job subió primero.
#
# Uso: scripts/guardar-datos.sh "mensaje del commit" ruta [ruta...]
#
# 1. Hace commit de las rutas dadas.
# 2. Trae lo publicado (pull --rebase). Si un archivo choca porque los dos jobs
#    lo escribieron, en ese archivo gana lo ya publicado; el resto del commit se
#    conserva. Antes (7 dic 2026) el choque dejaba el rebase a medias, los tres
#    intentos fallaban, el paso salía en verde y se perdía el corte entero.
# 3. valor-k.json se deriva de los demás archivos: se recalcula sobre lo que quedó.
# 4. Sube. Si tras 3 intentos no pudo, el paso falla en rojo.
set -u
msg=$1
shift
rama=${GITHUB_REF_NAME:-main}
espera=${GUARDAR_ESPERA:-15} # segundos entre intentos (las pruebas usan 0)

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -- "$@"
git diff --cached --quiet && { echo "Sin cambios que guardar."; exit 0; }
git commit -q -m "$msg"

resolver_choques() {
  local f
  for f in $(git diff --name-only --diff-filter=U); do
    echo "Choque en $f: se conserva lo ya publicado."
    git checkout --ours -- "$f" && git add -- "$f"
  done
  if git diff --cached --quiet; then
    git rebase --skip
  else
    GIT_EDITOR=true git rebase --continue
  fi
}

recalcular_regla_k() {
  [ -f package.json ] || return 0
  npm run -s regla-k >/dev/null 2>&1 || { echo "regla K no se pudo recalcular; se sube lo demás."; git checkout -- data/valor-k.json 2>/dev/null; return 0; }
  git add -- data/valor-k.json
  git diff --cached --quiet && return 0
  if [ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ]; then
    git commit -q -m "$msg"
  else
    git commit -q --amend --no-edit
  fi
}

for intento in 1 2 3; do
  if ! git pull -q --rebase origin "$rama"; then
    resolver_choques || { git rebase --abort; echo "intento $intento: rebase sin resolver"; sleep "$espera"; continue; }
  fi
  recalcular_regla_k
  git push -q origin "HEAD:$rama" && { echo "Datos guardados."; exit 0; }
  echo "push falló (intento $intento); se reintenta en ${espera} s"
  sleep "$espera"
done
echo "::error::No se pudieron guardar los datos tras 3 intentos."
exit 1
