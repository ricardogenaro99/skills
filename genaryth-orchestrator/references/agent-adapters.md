# Agent Adapters — Mecanismo por Agente

La skill define **roles** (Orchestrator / Executor). Esta tabla traduce cada rol al agente concreto.

| Agente | Rol habitual | Despacho / ejecución | Memoria Obsidian | Instrucciones que lee |
| :--- | :--- | :--- | :--- | :--- |
| `antigravity` | Secundario (Orchestrator o Executor si recibe el hilo) | `invoke_subagent` con `Model: "inherit"` y Briefing Contract | `Agent-Antigravity/` | `GEMINI.md` |
| `claude` | Principal: Orchestrator por defecto (Executor si se le despacha un contrato) | Como Orchestrator: herramienta `Agent` (ver «Claude como Orchestrator») o panel herdr. Como Executor: lee el contrato y escribe dentro de `authorized_scope` | `Agent-Claude/` | `CLAUDE.md` (symlink a `GEMINI.md`) + `~/.claude/rules/claude-agent.md` |
| `copilot` (Free) | Solo emergencia, cuando no hay otro agente disponible (asistencia en editor; no orquesta) | No despacha ni recibe contratos | Ninguna | `.github/copilot-instructions.md` → `GEMINI.md` |
| `shelbot` / `rimacbot` | Fuera de la orquestación de código | — | `Agent-Shelbot/` / `Agent-Rimacbot/` | — |

## Reglas comunes
- Cada agente escribe memoria **solo** en su carpeta `Agent-<id>/`. `Agent-Shared/` solo ante cambio de estado de proyectos o ADR.
- Push Safeguard, ADR-007 y `authorized_scope` aplican igual a todos los Executors.
- Un Executor no re-despacha trabajo a otros agentes; reporta al Orchestrator.

## Claude como Orchestrator
- **Despacho:** herramienta `Agent`. El prompt es el Briefing Contract completo (el subagente arranca sin contexto). Elegir `subagent_type` `general-purpose` salvo que haya un agente más específico; el rol (`subagent-backend`, etc.) va en el contrato (§ cabecera «Rol»). La instrucción de despachar viene de `CLAUDE.md` (modo Genaryth) y de la orden del Tech Lead; no requiere pedirla de nuevo.
- **Retorno:** llega como resultado de la herramienta `Agent`; no existe `send_message`. El Orchestrator verifica el SHA (`git rev-parse --verify`) antes de dar el ticket por cerrado.
- **Paralelismo:** varias llamadas `Agent` en un mismo mensaje solo si los `authorized_scope` son disjuntos. Para aislar staging, un worktree por contrato.
- **Tablero:** `docs/SPRINT_BOARD.md` manda en tickets de desarrollo; solo el Orchestrator lo actualiza.
- **Memoria:** `Agent-Claude/`. Correcciones del Tech Lead → `mistakes.md` en el mismo turno.
- **Sin atribución:** commits, PRs y docs sin firma de Claude (regla global de `claude-agent.md`).

## Preparación para herdr (multiagente en paralelo)
Estado: preparado, **no activado**. No hay flujo herdr probado; no inventar comandos.
1. Un panel/worktree por Briefing Contract; cada uno toma `.genaryth/briefings/<TICKET>.md`.
2. `authorized_scope` mutuamente disjuntos (ver Parallel-Dispatch Guardrail). Contratos sobre `packages/common/**` o `package.json` van en secuencia.
3. Un worktree por panel para evitar colisiones de staging.
4. El retorno (§6 del contrato) se escribe en `.genaryth/briefings/<TICKET>.result.md` además de reportarse al Orchestrator.
5. Cuando se adopte herdr, documentar aquí el comando real de despacho y el hook de estado (`~/.claude/hooks/herdr-agent-state.sh` ya está instalado para Claude).
