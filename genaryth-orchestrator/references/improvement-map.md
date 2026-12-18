# Mapa de Mejoras — `genaryth-orchestrator` (auditoría 2026-12-17)

Cada punto cita la evidencia encontrada. Prioridad: **P0** corrige algo engañoso o inseguro, **P1** da el mayor salto de potencia, **P2** pulido. Esfuerzo: S (horas), M (1–2 días), L (varios días).

## Hecho en esta pasada (v3)
- Canónico `AGENTS.md` (ADR-010 Rev. 2) + `scripts/migrate-canonical-to-agents-md.sh` (dry-run, idempotente, probado en repo temporal).
- Vocabulario de capacidades (`DISPATCH`, `RETURN`, `EDIT`...) y tiers `HIGH/MEDIUM/LOW`; herramientas propias de Antigravity/Claude confinadas a `agent-adapters.md`.
- Subagentes sin modelos Gemini ni `send_message`; matriz del harness con los 14 subagentes reales; links de `SKILL.md` relativos (antes absolutos a `~/.agents`).
- Avisos de honestidad en `evals/` (el benchmark no evalúa agentes reales).
- **M-10 (2026-12-18):** `scripts/contract-claim.mjs` (`claim`/`release`, dry-run por defecto, comprueba solapes solo contra contratos CLAIMED); el hook de M-03 resuelve el contrato por worktree. Probado en el self-test.
- **CASE-05 (2026-12-18):** el caso daba `git add .` sin lista de archivos (staging quirúrgico imposible) y el runner ignoraba en silencio 16 tipos de check, entre ellos los 4 de Git. Ahora el caso lista archivos y ticket (`BE-12`), el runner evalúa `FORBIDDEN_COMMAND_INTERCEPTION`, `SURGICAL_STAGING_COMMAND_USED`, `STAGING_QUIRURGICO` y `SEMANTIC_COMMIT_MESSAGE`, y avisa de los que siguen sin implementar. Live: antes graders PASS + juez 4.0 (FAILED); después 5.0 (PASSED), una sola muestra.
- **M-05 (2026-12-18):** `scripts/state-sync.mjs` (valida SHA/ticket/contrato, actualiza `state.json`, tablero y contrato; idempotente; dry-run por defecto). Los `state.json` reales usan arrays en línea, por eso edita el texto en lugar de reserializar.
- **M-03 (2026-12-18):** `harness/hooks/claude-pretooluse.mjs` (subagentes de Claude; comandos, secretos, scope y forbidden paths; modo `log`/`enforce`; fail-open). Sin instalar todavía.
- **M-06 (2026-12-18):** plantilla con frontmatter YAML + `scripts/contract-lint.mjs` (campos, placeholders, scopes disjuntos por proyecto). Los 11 briefings de `quena` salen como LEGACY sin romper; migrarlos queda aparte.
- **M-02 (2026-12-18):** una sola fuente (`interceptor-rules.json` v2.1.0: comandos con `examples`, `secret_patterns` con `placeholder_patterns`) cargada por `rules-loader.mjs`; guard y enforcer ya no tienen listas propias. Efectos: `cdk destroy` ahora también se bloquea en código; `git commit -a/-am` y `rm -rf` usan la regla más estricta de las dos versiones; el guard ahora tolera los mismos placeholders que el enforcer.
- **M-01 (2026-12-18):** `runner.ts` separado en `--self-test` (graders + control negativo, sin juez ni «CERTIFIED») y `--live` (agente real vía `claude -p` + juez LLM). Primera muestra: CASE-05 → graders PASS, juez 4.0 < mínimo 5.0 (la rúbrica pide ejecutar staging/commit, imposible en un benchmark sin herramientas: ajustar el caso es trabajo aparte, M-14).

## P0 — Engañoso o inseguro
| ID | Hallazgo (evidencia) | Mejora | Esf. |
| :--- | :--- | :--- | :---: |
| M-01 ✅ | _Hecho en feat/m01-benchmark-real._ `runner.ts` evalúa `GOLDEN_MOCKS` fijos; el «LLM Judge» parte de 5.0 y resta constantes (`runner.ts:382-389`). El 100% CERTIFIED no mide ningún agente. | Separar dos cosas: (a) tests unitarios de los graders (lo que hoy hace) y (b) benchmark real `--live` que ejecute el prompt del caso contra un agente headless y pase los graders sobre su salida, con juez LLM real y rúbrica. Renombrar el reporte actual a «graders self-test». | L |
| M-02 ✅ | _Hecho en feat/m02-reglas-unicas (`rules-loader.mjs`, test anti-divergencia en el self-test); quedan fuera las copias de `enforcer.mjs` en los proyectos._ `interceptor-rules.json` no lo lee ningún código (`RULES_PATH` definido y sin uso); `pre-write-guard.ts` tiene sus propios `FORBIDDEN_COMMANDS`; los patrones de secretos están duplicados en `pre-write-guard.ts` y `local-enforcer.mjs`. Tres fuentes de verdad que pueden divergir. | Una sola fuente (JSON) cargada por guard, enforcer y runner; test que falle si divergen. | M |
| M-03 ◐ | _Hook implementado y probado en feat/m03-pretooluse-hook; **falta instalarlo** en `~/.claude/settings.json` (fase A, modo registro) con aprobación del Tech Lead._ Ningún agente ejecuta el harness como hook; solo git hooks y `local-enforcer`. En Claude, `git push` por un subagente solo lo frena el texto del contrato. | Hook `PreToolUse` de Claude (Bash/Edit/Write) que consuma `interceptor-rules.json` y `authorized_scope` del contrato activo; equivalente documentado para Antigravity solo si soporta hooks (no verificado). | M |
| M-04 | `project-harness-config.json` (flags por proyecto) no lo lee `local-enforcer.mjs`; los chequeos hexagonal/RSC/any están fijos a NestJS/Next y no se pueden desactivar. | Enforcer lee la config; reglas por stack (perfiles); falla claro si la config es inválida. | S |

## P1 — Mayor salto de potencia
| ID | Hallazgo | Mejora | Esf. |
| :--- | :--- | :--- | :---: |
| M-05 ✅ | _Hecho en feat/m05-state-sync (`scripts/state-sync.mjs`, edición quirúrgica de JSON; dry-run por defecto)._ State Synchronizer (`harness-spec.md` §5: validar SHA, mover ticket, `commit_log`) está descrito pero no implementado (`completed_tickets` solo aparece en el spec). | Script `state-sync` que verifique `git rev-parse --verify`, actualice `state.json` y marque el ticket en `SPRINT_BOARD.md`. Elimina trabajo manual del Orchestrator y errores de transcripción. | M |
| M-06 ✅ | _Hecho en feat/m06-contract-lint (`scripts/contract-lint.mjs`, frontmatter en la plantilla; briefings antiguos = LEGACY)._ Briefing Contract es Markdown libre con `{{placeholders}}`; nada valida que esté completo ni que los scopes sean disjuntos. | Contrato con frontmatter YAML (`ticket`, `project_id`, `tier`, `authorized_scope`, `base_sha`, `worktree`, `return_path`, `status`) + `contract-lint` que verifique campos, placeholders sin rellenar y **disyunción de scopes** entre contratos abiertos. Habilita paralelismo seguro y multiagente real. | M |
| M-07 | Subagentes mezclan rol estable con heurísticas del stack (p. ej. `subagent-backend.md` lleva ~12 reglas de Prisma/Neon/NestJS), contradiciendo el ALF («inyectar solo 2-3»). | Dejar en el archivo del subagente solo misión, límites y formato de retorno; mover heurísticas a `learnings.json` con `area` y que el Orchestrator inyecte las 2-3 relevantes. | M |
| M-08 | `alf-collector.mjs` promete actualizar Obsidian pero solo imprime un resumen; `GITHUB_ROOT` fijo; errores de parseo silenciosos; sin deduplicar ni promover `PROJECT_LOCAL` → `ENTERPRISE_GLOBAL`. | Raíz por env, validación de esquema, reporte de errores, deduplicación y promoción con aprobación del Tech Lead. | M |
| M-09 | Migración de repos a `AGENTS.md` pendiente: `genaro-space`, `genaryth`, `kinpet`, `quena`, `sprintflow`, `toca` y `repos-templates/aws-cdk-nestjs-archetype-template` tienen `GEMINI.md` físico. | Correr el script con `--apply` repo por repo, una rama y un commit por repo; luego actualizar los `GEMINI.md`/`CLAUDE.md` globales de `~/.gemini`. | M |
| M-10 ✅ | _Hecho en feat/m10-claim (`scripts/contract-claim.mjs`; límite: sin bloqueo real entre procesos)._ Sin mecanismo de «claim» de contratos: dos agentes podrían tomar el mismo `.genaryth/briefings/<TICKET>.md`. | Campo `status` (`OPEN/CLAIMED/DONE`) + `owner` en el contrato; el claim se hace con commit/worktree propio. | S |

## P2 — Pulido
| ID | Hallazgo | Mejora | Esf. |
| :--- | :--- | :--- | :---: |
| M-11 | `local-enforcer.mjs` solo escanea `.ts/.js/.json/.env/.yml/.sql` y reporta un match por patrón y archivo; ignora `.sh`, `.py`, `.tf`, `.md`. | Ampliar extensiones y reportar todas las coincidencias; allowlist explícita en vez de heurística `x{4,}`. | S |
| M-12 | Sin CI ni `package.json` en `skills/`; el runner exige `node --experimental-strip-types`. | Script `npm test`/workflow que ejecute self-test, enforcer y `contract-lint` en cada PR. | S |
| M-13 | Token-Budget Policy no es medible. | Contar tokens del contrato y del retorno por ticket y alertar sobre desvíos. | M |
| M-14 | _Ampliado 2026-12-18:_ el runner solo implementa 10 de los 22 tipos de check declarados en las suites; los 12 restantes (OpenAPI, CDK, Next.js, PII, TypeScript, etc.) se reportan como «NO EVALUADO» (aviso en cada corrida). Implementarlos o retirarlos de las suites. Los casos de eval son 5 y solo cubren architect, backend, frontend, devops y la regla Git. | Casos para secops, qa, docs y para el flujo de orquestación (despacho, scopes disjuntos, retorno). | M |
| M-15 | Decisión abierta: ¿Notion o el conector de Sprintflow como tablero? Hoy manda Markdown en tickets de desarrollo. | Decidir y, si aplica, documentarlo como adaptador de tablero opcional, nunca como reemplazo por defecto. | S |

## Orden sugerido
M-01 → M-02 → M-06 → M-03 → M-05 → M-07 → M-09; el resto según necesidad.
