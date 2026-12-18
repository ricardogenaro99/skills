# Tríada de Gobernanza Universal Multi-Agente mediante Symlinks SSOT (ADR-010 Rev. 2)

> **Rev. 2 (2026-12-17):** el archivo físico canónico pasa de `GEMINI.md` a `AGENTS.md`. Motivo: `AGENTS.md` es el nombre neutro (no pertenece a ningún proveedor) y Claude es ahora el agente principal. Rev. 1 usaba `GEMINI.md` porque Antigravity era el principal.

## 1. Contexto & Diagnóstico
Cada asistente, CLI o IDE busca sus directivas en un archivo específico de la raíz del repo:

* **Claude Code (Anthropic):** `CLAUDE.md`.
* **Google Antigravity / Gemini CLI:** `GEMINI.md`.
* **Cursor IDE:** `.cursorrules` (o `.cursor/rules`).
* **OpenCode / Aider / estándar abierto:** `AGENTS.md`.
* **GitHub Copilot:** `.github/copilot-instructions.md`.

Mantener varios archivos independientes genera drift de directivas. La solución es un único archivo físico y enlaces simbólicos (SSOT).

> **No verificado:** si una versión concreta de Antigravity, Cursor o Copilot ya lee `AGENTS.md` de forma nativa. La tríada de symlinks no depende de ello: cada agente sigue encontrando su archivo.

---

## 2. Decisión de Arquitectura: La Tríada de Symlinks POSIX
1. **Archivo Físico Maestro Canónico:** `AGENTS.md` en la raíz contiene el 100% de la gobernanza viva (directiva multiagente `genaryth-orchestrator`, 5 Gateways, Git ADR-007 Rev. 2, estándares).
2. **Tríada de Symlinks relativos** apuntando a `AGENTS.md`:
   ```bash
   ln -s AGENTS.md CLAUDE.md
   ln -s AGENTS.md GEMINI.md
   ln -s AGENTS.md .cursorrules
   ```
3. **Transición:** un repo que aún conserva `GEMINI.md` como original sigue siendo válido. Se migra con `scripts/migrate-canonical-to-agents-md.sh <repo> --apply` (dry-run por defecto; exige working tree limpio; no commitea). **Nunca** mantener dos originales a la vez.

---

## 3. Matriz de Compatibilidad

| Entorno / Asistente | Archivo que busca | Resolución | Estado |
| :--- | :--- | :--- | :---: |
| **Claude Code** | `CLAUDE.md` | Symlink a `AGENTS.md` | ✅ |
| **Google Antigravity / Gemini CLI** | `GEMINI.md` | Symlink a `AGENTS.md` | ✅ |
| **Cursor IDE** | `.cursorrules` | Symlink a `AGENTS.md` | ✅ |
| **OpenCode / Aider** | `AGENTS.md` | Archivo físico canónico | ✅ |
| **GitHub Copilot** | `.github/copilot-instructions.md` | Symlink a `AGENTS.md` (o stub que lo referencie) | ✅ |

---

## 4. Checklist de Kickoff y Auditoría Preventiva
Todo Orchestrator o subagente de DevOps verifica la tríada en los Quality Gates de inicio:

```bash
#!/usr/bin/env bash
# Verifica y repara la tríada de symlinks hacia AGENTS.md
set -euo pipefail
[ -f AGENTS.md ] && [ ! -L AGENTS.md ] || { echo "❌ AGENTS.md debe ser el archivo físico canónico."; exit 1; }
for link in CLAUDE.md GEMINI.md .cursorrules; do
  if [ -L "$link" ] && [ "$(readlink "$link")" = "AGENTS.md" ]; then
    echo "✅ $link -> AGENTS.md"
  else
    echo "🔗 Reparando $link -> AGENTS.md"; rm -f "$link"; ln -s AGENTS.md "$link"
  fi
done
```

---

## 5. Consideraciones de Git y Sistemas Operativos
1. **Preservación en Git:** Git versiona los symlinks como punteros (modo 120000) sin duplicar contenido.
2. **Windows / WSL:** asegurar `git config core.symlinks true` para que los symlinks no se clonen como archivos de texto plano.
3. **Drift:** una copia en lugar de un symlink se desincroniza en silencio; verificar con `ls -l`.
