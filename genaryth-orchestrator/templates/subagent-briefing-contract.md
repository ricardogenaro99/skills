# Subagent Briefing Contract (Plantilla Inmutable de Despacho Técnico)

## Frontmatter validable (obligatorio desde M-06)
El contrato persistido en `.genaryth/briefings/<TICKET>.md` abre con este frontmatter YAML. Lo valida `scripts/contract-lint.mjs` (campos completos, sin `{{placeholders}}`, `authorized_scope` disjunto entre contratos abiertos del mismo proyecto). Subconjunto de YAML admitido: `clave: valor`, listas con `- item` y listas en línea `[a, b]`.

| Campo | Obligatorio | Valores / notas |
| :--- | :---: | :--- |
| `ticket` | ✅ | Igual al nombre del archivo (`BE-01` ⇒ `BE-01.md`) |
| `project_id` | ✅ | ID del proyecto; el solapamiento se evalúa solo dentro del mismo `project_id` |
| `role` | ✅ | Subagente (`subagent-backend`, ...) |
| `tier` | ✅ | `HIGH` \| `MEDIUM` \| `LOW` |
| `authorized_scope` | ✅ | Lista de globs (`apps/api/src/**`) |
| `quality_gate` | ✅ | Lista de comandos con Exit Code 0 |
| `base_sha` | ✅ | SHA desde el que parte el trabajo |
| `status` | ✅ | `OPEN` \| `CLAIMED` \| `DONE`. Ciclo: `OPEN` →(`contract-claim claim`)→ `CLAIMED` →(`state-sync`)→ `DONE`; `contract-claim release` devuelve `CLAIMED` a `OPEN` |
| `return_path` | ✅ | Dónde escribir el retorno (`.genaryth/briefings/<TICKET>.result.md`) |
| `owner`, `worktree`, `depends_on`, `branch` | opcional | `depends_on`: lista de tickets; un solape con un contrato del que depende es aviso, no error |

```yaml
---
ticket: {{TICKET_ID}}
project_id: {{PROJECT_ID}}
role: {{SUBAGENT_TYPE}}
tier: MEDIUM
authorized_scope:
  - {{AUTHORIZED_SCOPE_PATH}}/**
quality_gate:
  - {{QUALITY_GATE_COMMAND}}
base_sha: {{BASE_SHA}}
status: OPEN
return_path: .genaryth/briefings/{{TICKET_ID}}.result.md
---
```
Los `{{...}}` de esta plantilla se rellenan al instanciarla; el linter rechaza cualquiera que quede. Los briefings antiguos sin frontmatter se reportan como `LEGACY` (aviso, no error) hasta que se migren.

```markdown
# 🏛️ CONTRATO DE MISIÓN TÉCNICA — GENARYTH VENTURE STUDIO
**Proyecto:** {{PROJECT_NAME}} (ID: `{{PROJECT_ID}}`)
**Ticket:** [{{TICKET_ID}}] — {{TICKET_TITLE}}
**Hilo:** Hilo {{THREAD_ID}}: {{THREAD_NAME}}
**Rol:** {{SUBAGENT_ROLE}} ({{SUBAGENT_TYPE}})

## 1. Misión & Criterios BDD
{{TASK_DESCRIPTION_AND_REQUIREMENTS}}

- **Dado que** {{GIVEN_CONTEXT}}
- **Cuando** {{WHEN_ACTION_OCCURS}}
- **Entonces** {{THEN_OBSERVABLE_RESULT}}

## 2. Aislamiento de Código Autorizado (Scope Boundary)
- **Directorio Raíz Autorizado:** `{{AUTHORIZED_SCOPE_PATH}}`
- **Archivos / Módulos Permitidos:**
{{AUTHORIZED_FILES_OR_PATTERNS}}
- 🚫 **LÍMITE ESTRICTO:** Prohibido crear, modificar o eliminar archivos fuera de las rutas autorizadas. Cambios en contratos (`packages/common/`) requieren reporte al Orchestrator.

## 3. Quality Gate Mandatorio (Exit Code 0)
Ejecutar antes de comitear y verificar salida limpia sin errores ni warnings:
```bash
{{QUALITY_GATE_COMMANDS}}
```

## 4. Heurísticas & Lecciones Previas (Filtradas por Área)
{{PREVIOUS_LEARNINGS_AND_HEURISTICS}}
*(Nota para el Orchestrator: generar este bloque con `node scripts/heuristics-select.mjs --area {{SUBAGENT_AREA}} --project <repo>` (2-3 heurísticas por área y stack del proyecto, más la mejor lección propia del repo). Prohibido inyectar el catálogo completo de aprendizajes).*

## 5. Protocolo Git ADR-007 (Staging Quirúrgico & Commit Local)
1. **Staging Explícito:** `git add {{EXPLICIT_STAGING_PATHS_EXAMPLE}}` (Prohibido `git add .` o `-A`).
2. **Commit Local:** `git commit -m "{{COMMIT_CONVENTION_TYPE}}({{COMMIT_SCOPE}}): {{COMMIT_SUMMARY}} ({{TICKET_ID}})"`
3. 🚫 **PROHIBIDO GIT PUSH:** Exclusivo del Orchestrator con autorización del Tech Lead.

## 6. Retorno al Orchestrator
Emitir el reporte al Orchestrator (canal definido por el adaptador del agente activo en `references/agent-adapters.md`; en ejecución paralela escribirlo también en `.genaryth/briefings/{{TICKET_ID}}.result.md`) con el siguiente formato exacto. No editar `docs/SPRINT_BOARD.md`: lo actualiza solo el Orchestrator.
```markdown
### 🏁 Tarea Finalizada: [{{TICKET_ID}}]
- Commit SHA: `[SHA_HASH]`
- Archivos Modificados: [lista de rutas]
- Quality Gate: ✅ Exit Code 0
- Resumen Técnico: [1 a 2 líneas concisas]

### 💡 LEARNING & FRICTION LOG (Opcional si hubo fricción no documentada)
- Fricción: [Descripción breve]
- Solución: [Solución limpia]
- Regla Recomendada: [Instrucción preventiva]
- Ámbito: [PROJECT_LOCAL | ENTERPRISE_GLOBAL]
```
```
