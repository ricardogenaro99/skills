#!/usr/bin/env bash
# Gate local del repo skills (M-12): self-test del harness + escaneo de secretos.
# Uso:  scripts/check.sh            -> corre el gate
#       scripts/check.sh --install  -> instala este gate como hook pre-push de este clon
# Sin GitHub Actions: el gate es local (decision del Tech Lead).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SELF="$ROOT/genaryth-orchestrator/scripts/check.sh"

if [ "${1:-}" = "--install" ]; then
  HOOK="$(git -C "$ROOT" rev-parse --git-path hooks)/pre-push"
  mkdir -p "$(dirname "$HOOK")"
  if [ -e "$HOOK" ] && ! grep -q "genaryth-orchestrator/scripts/check.sh" "$HOOK"; then
    echo "Ya existe un pre-push ajeno en $HOOK; no lo piso. Agrega manualmente: $SELF" >&2
    exit 1
  fi
  printf '#!/bin/sh\nexec "%s"\n' "$SELF" > "$HOOK"
  chmod +x "$HOOK"
  echo "pre-push instalado en $HOOK"
  exit 0
fi

cd "$ROOT"
echo "[check] 1/2 self-test del harness"
node --experimental-strip-types genaryth-orchestrator/harness/runner.ts --self-test > /dev/null
echo "[check] 2/2 local-enforcer (secretos y limites)"
node genaryth-orchestrator/harness/local-enforcer.mjs > /dev/null
echo "[check] OK"
