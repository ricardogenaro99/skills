#!/usr/bin/env bash
# Migra un repo Genaryth de GEMINI.md-original a AGENTS.md-original (ADR-010 Rev. 2).
# Uso: migrate-canonical-to-agents-md.sh [ruta-del-repo] [--apply]
# Sin --apply solo muestra el plan (dry-run). No hace commit ni push.
set -euo pipefail

REPO="${1:-.}"
APPLY=0
for a in "$@"; do [ "$a" = "--apply" ] && APPLY=1; done
[ "$REPO" = "--apply" ] && REPO="."
cd "$REPO"

run() { if [ "$APPLY" = 1 ]; then echo "+ $*"; "$@"; else echo "[dry-run] $*"; fi; }

# Estado actual
if [ -f AGENTS.md ] && [ ! -L AGENTS.md ]; then
  echo "AGENTS.md ya es el original."
  CANON_DONE=1
else
  CANON_DONE=0
fi

if [ "$CANON_DONE" = 0 ]; then
  if [ ! -f GEMINI.md ] || [ -L GEMINI.md ]; then
    echo "Error: no hay GEMINI.md original (archivo físico) que migrar." >&2
    exit 1
  fi
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Error: no es un repo git." >&2; exit 1; }
  if [ -n "$(git status --porcelain)" ]; then
    echo "Error: working tree sucio; commitea o stashea antes de migrar." >&2
    exit 1
  fi
  # AGENTS.md hoy suele ser un symlink a GEMINI.md: hay que quitarlo antes del git mv
  [ -L AGENTS.md ] && run git rm -q -f AGENTS.md
  run git mv GEMINI.md AGENTS.md
fi

# Tríada de symlinks relativos hacia AGENTS.md
for link in CLAUDE.md GEMINI.md .cursorrules; do
  if [ -L "$link" ] && [ "$(readlink "$link")" = "AGENTS.md" ]; then
    echo "OK $link -> AGENTS.md"
  else
    if [ -e "$link" ] || [ -L "$link" ]; then run rm -f "$link"; fi
    run ln -s AGENTS.md "$link"
    run git add "$link"
  fi
done
[ "$APPLY" = 1 ] && run git add AGENTS.md

echo
echo "Verificación:"; ls -l AGENTS.md CLAUDE.md GEMINI.md .cursorrules 2>/dev/null || true
[ "$APPLY" = 1 ] && echo "Cambios en staging. Commit sugerido: chore(governance): AGENTS.md como original, tríada de symlinks (ADR-010 Rev. 2)" || echo "Dry-run: repite con --apply para ejecutar."
