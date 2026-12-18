# Agent Adapters — Capacidades y Mecanismo por Agente

La skill define **roles** (Orchestrator / Executor) y **capacidades abstractas**. Esta tabla traduce ambos al agente concreto. Ningún otro archivo de la skill debe citar herramientas propias de un agente: si hace falta, remite aquí.

## 1. Jerarquía de agentes
1. `claude` — **principal**: orquesta por defecto.
2. `antigravity` — **secundario**: respaldo; orquesta o ejecuta si recibe el hilo.
3. `copilot` (Free) — **solo emergencia**, cuando no hay otro agente disponible; no orquesta ni ejecuta contratos.
4. `shelbot` / `rimacbot` — fuera de la orquestación de código.

## 2. Vocabulario de capacidades (usado en toda la skill)
| Capacidad | Significado |
| :--- | :--- |
| `DISPATCH` | Entregar un Briefing Contract a un subagente/Executor y recibir su resultado |
| `RETURN` | Devolver el reporte (§6 del contrato) al Orchestrator |
| `READ_RANGE` | Leer un archivo por rango de líneas o búsqueda acotada |
| `EDIT` | Modificar un archivo existente por diff o reemplazo quirúrgico |
| `WRITE` | Crear o reescribir un archivo completo |
| `SHELL` | Ejecutar comandos de terminal |
| `ENFORCE` | Bloquear acciones prohibidas en runtime (hook, interceptor) |

## 3. Tiers de razonamiento (neutros)
Cada subagente declara `HIGH`, `MEDIUM` o `LOW`. El adaptador lo traduce al modelo disponible; la skill no nombra modelos.

| Tier | Uso | `claude` | `antigravity` |
| :--- | :--- | :--- | :--- |
| `HIGH` | architect, secops | modelo más capaz disponible | modelo más capaz disponible |
| `MEDIUM` | backend, process, data-ai, uiux (design system) | modelo intermedio | `Model: "inherit"` |
| `LOW` | frontend, mobile, devops, sre, qa, automation, po, docs | modelo ligero | `Model: "inherit"` o ligero |

*(Los nombres de modelo concretos se eligen al despachar; no se fijan en la skill para que no caduquen.)*

## 4. Mapa por agente
| Agente | Rol habitual | `DISPATCH` / `RETURN` | Memoria Obsidian | Instrucciones que lee |
| :--- | :--- | :--- | :--- | :--- |
| `claude` | Principal: Orchestrator por defecto (Executor si se le despacha un contrato) | Orchestrator: herramienta `Agent` (§6) o panel herdr. Retorno = resultado de la herramienta | `Agent-Claude/` | `CLAUDE.md` → `AGENTS.md` + `~/.claude/rules/claude-agent.md` |
| `antigravity` | Secundario (Orchestrator o Executor si recibe el hilo) | `invoke_subagent` con `Model: "inherit"`; retorno por `send_message` | `Agent-Antigravity/` | `GEMINI.md` → `AGENTS.md` |
| `copilot` (Free) | Solo emergencia (asistencia en editor; no orquesta) | No despacha ni recibe contratos | Ninguna | `.github/copilot-instructions.md` → `AGENTS.md` |
| `shelbot` / `rimacbot` | Fuera de la orquestación de código | — | `Agent-Shelbot/` / `Agent-Rimacbot/` | — |

Herramientas propias que aparecen solo aquí: `Agent` (Claude); `invoke_subagent`, `send_message` (Antigravity).

## 5. Reglas comunes
- Cada agente escribe memoria **solo** en su carpeta `Agent-<id>/`. `Agent-Shared/` solo ante cambio de estado de proyectos o ADR.
- Push Safeguard, ADR-007 y `authorized_scope` aplican igual a todos los Executors.
- Un Executor no re-despacha trabajo a otros agentes; reporta al Orchestrator.
- Si el agente activo no soporta `DISPATCH`, el Tech Lead debe abrir el Executor a mano y pasarle el contrato por archivo (`.genaryth/briefings/<TICKET>.md`).

## 6. Claude como Orchestrator
- **Despacho:** herramienta `Agent`. El prompt es el Briefing Contract completo (el subagente arranca sin contexto). Elegir `subagent_type` `general-purpose` salvo que haya un agente más específico; el rol (`subagent-backend`, etc.) va en el contrato (§ cabecera «Rol»). La instrucción de despachar viene de `AGENTS.md`/`CLAUDE.md` (modo Genaryth) y de la orden del Tech Lead; no requiere pedirla de nuevo.
- **Retorno:** llega como resultado de la herramienta `Agent`; no existe `send_message`. El Orchestrator verifica el SHA (`git rev-parse --verify`) antes de dar el ticket por cerrado.
- **Paralelismo:** varias llamadas `Agent` en un mismo mensaje solo si los `authorized_scope` son disjuntos. Para aislar staging, un worktree por contrato.
- **Tablero:** `docs/SPRINT_BOARD.md` manda en tickets de desarrollo; solo el Orchestrator lo actualiza.
- **Memoria:** `Agent-Claude/`. Correcciones del Tech Lead → `mistakes.md` en el mismo turno.
- **Sin atribución:** commits, PRs y docs sin firma de Claude (regla global de `claude-agent.md`).

## 7. Enforcement por agente (`ENFORCE`)
El harness (`interceptor-rules.json`, `pre-write-guard.ts`) es hoy una **librería de reglas**, no un hook activo en ningún agente. Capas reales:
| Capa | Aplica a | Estado |
| :--- | :--- | :--- |
| Git hooks (`.husky`, `templates/hooks/pre-push`) y `local-enforcer.mjs` (`harness:check:staged`) | Todos los agentes | Activo en repos que lo instalan |
| Hook de pre-ejecución del agente (en Claude, `PreToolUse` sobre Bash/Edit/Write) | Claude, solo llamadas de **subagentes** en repos con `.genaryth/` | **Implementado** (`harness/hooks/claude-pretooluse.mjs`, M-03); **instalación en `~/.claude/settings.json` pendiente de aprobación**. Ver `harness/harness-spec.md` §6.3 |
| Texto del Briefing Contract | Todos | Activo, pero depende de que el modelo lo respete |

## 8. Preparación para herdr (multiagente en paralelo)
Estado: preparado, **no activado**. No hay flujo herdr probado; no inventar comandos.
1. Un panel/worktree por Briefing Contract; cada uno toma `.genaryth/briefings/<TICKET>.md`.
2. `authorized_scope` mutuamente disjuntos (ver Parallel-Dispatch Guardrail), verificado con `node scripts/contract-lint.mjs --dir .genaryth/briefings` antes de despachar.
   **Claim (M-10):** justo antes de despachar, el Orchestrator ejecuta `node scripts/contract-claim.mjs claim --ticket <ID> --owner <agente> [--worktree <ruta>] --apply` (dry-run sin `--apply`). Solo reclama contratos `OPEN` con frontmatter, rechaza un segundo claim de otro owner y un claim que solape con contratos ya `CLAIMED`. Si el Executor falla: `contract-claim.mjs release --ticket <ID>`. El cierre (`DONE`) lo hace `state-sync`. Con `--worktree`, el hook de M-03 resuelve el contrato por el `cwd` del subagente. Límite: no hay bloqueo real entre procesos (se relee el archivo antes de escribir y se aborta si cambió); en paralelo real, un claim por worktree y el conflicto aparece al mergear. Contratos sobre `packages/common/**` o `package.json` van en secuencia.
3. Un worktree por panel para evitar colisiones de staging.
4. El retorno (§6 del contrato) se escribe en `.genaryth/briefings/<TICKET>.result.md` además de reportarse al Orchestrator.
5. Cuando se adopte herdr, documentar aquí el comando real de despacho y el hook de estado (`~/.claude/hooks/herdr-agent-state.sh` ya está instalado para Claude).
