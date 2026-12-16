# Agent Adapters — Mecanismo por Agente

La skill define **roles** (Orchestrator / Executor). Esta tabla traduce cada rol al agente concreto.

| Agente | Rol habitual | Despacho / ejecución | Memoria Obsidian | Instrucciones que lee |
| :--- | :--- | :--- | :--- | :--- |
| `antigravity` | Orchestrator | `invoke_subagent` con `Model: "inherit"` y Briefing Contract | `Agent-Antigravity/` | `GEMINI.md` |
| `claude` | Executor (u Orchestrator si recibe el hilo) | Como Executor: lee el contrato y escribe dentro de `authorized_scope`. Como Orchestrator: herramienta `Agent` o panel herdr | `Agent-Claude/` | `CLAUDE.md` (symlink a `GEMINI.md`) + `~/.claude/rules/claude-agent.md` |
| `copilot` (Free) | Ninguno (solo asistencia en editor) | No despacha ni recibe contratos | Ninguna | `.github/copilot-instructions.md` → `GEMINI.md` |
| `shelbot` / `rimacbot` | Fuera de la orquestación de código | — | `Agent-Shelbot/` / `Agent-Rimacbot/` | — |

## Reglas comunes
- Cada agente escribe memoria **solo** en su carpeta `Agent-<id>/`. `Agent-Shared/` solo ante cambio de estado de proyectos o ADR.
- Push Safeguard, ADR-007 y `authorized_scope` aplican igual a todos los Executors.
- Un Executor no re-despacha trabajo a otros agentes; reporta al Orchestrator.

## Preparación para herdr (multiagente en paralelo)
Estado: preparado, **no activado**. No hay flujo herdr probado; no inventar comandos.
1. Un panel/worktree por Briefing Contract; cada uno toma `.genaryth/briefings/<TICKET>.md`.
2. `authorized_scope` mutuamente disjuntos (ver Parallel-Dispatch Guardrail). Contratos sobre `packages/common/**` o `package.json` van en secuencia.
3. Un worktree por panel para evitar colisiones de staging.
4. El retorno (§6 del contrato) se escribe en `.genaryth/briefings/<TICKET>.result.md` además de reportarse al Orchestrator.
5. Cuando se adopte herdr, documentar aquí el comando real de despacho y el hook de estado (`~/.claude/hooks/herdr-agent-state.sh` ya está instalado para Claude).
