# Agent Execution Harness — Especificación Técnica & Runtime Guardrails (GASF v2.0)

## 1. Visión General & Filosofía
El **Agent Execution Harness** de Genaryth Venture Studio es la capa de contención, aislamiento y gobierno en tiempo de ejecución (Runtime Sandboxing & Guardrails) que envuelve a los subagentes especializados durante todo el ciclo de desarrollo asistido por IA.

En sistemas multiagente de alta velocidad, permitir que los modelos de lenguaje ejecuten comandos de terminal o modifiquen archivos sin supervisión estricta conduce inevitablemente a colisiones de código (*git chancado*), fugas de secretos, sobrecostos de tokens (*context bloating*), caídas de pipelines de CI/CD y despliegues accidentales.

El Execution Harness resuelve esto mediante 4 pilares tecnológicos:
1. **Context Pruning Engine:** Aislamiento quirúrgico del contexto inyectado a cada subagente.
2. **Tool Sandbox Matrix:** Matriz de permisos y accesos por rol y frontera de directorio (*Scope Boundaries*).
3. **Policy Interceptor:** Interceptor estricto en tiempo de ejecución que frena comandos prohibidos.
4. **State Synchronizer:** Persistencia y trazabilidad automática hacia `.genaryth/state.json`.
5. **Token-Budget & Conciseness Guard:** Blindaje contra verbosidad innecesaria y context bloating en reportes operativos.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        GENARYTH AGENT EXECUTION HARNESS                                 │
├────────────────────────────────────────────────────────────────────────────────────────┤
│  [Tech Lead / Ricardo Genaro] ──> [Engagement & Delivery Lead / Orchestrator]          │
│                                           │                                            │
│                                  Subagent Briefing                                     │
│                                      Contract                                          │
│                                           ▼                                            │
│  ┌──────────────────────────────────────────────────────────────────────────────────┐  │
│  │                              EXECUTION HARNESS                                   │  │
│  │                                                                                  │  │
│  │   ┌────────────────────────┐      ┌──────────────────────────────────────────┐   │  │
│  │   │ Context Pruning Engine │      │ Tool Sandbox Matrix                      │   │  │
│  │   │ (Zero-Bloat Injection) │      │ (Read-Only / Scoped Write / No-Terminal) │   │  │
│  │   └───────────┬────────────┘      └────────────────────┬─────────────────────┘   │  │
│  │               │                                        │                         │  │
│  │               ▼                                        ▼                         │  │
│  │   ┌──────────────────────────────────────────────────────────────────────────┐   │  │
│  │   │ Policy Interceptor (interceptor-rules.json)                              │   │  │
│  │   │ 🚫 git add .  🚫 git push  🚫 cdk deploy  🚫 prisma migrate reset        │   │  │
│  │   └───────────────────────────────────┬──────────────────────────────────────┘   │  │
│  │                                       │                                          │  │
│  │                                       ▼                                          │  │
│  │                         [Specialized Subagent Execution]                         │  │
│  │                      (subagent-backend, subagent-frontend, etc.)                 │  │
│  │                                       │                                          │  │
│  │                                       ▼                                          │  │
│  │   ┌──────────────────────────────────────────────────────────────────────────┐   │  │
│  │   │ State Synchronizer -> .genaryth/state.json & SPRINT_BOARD.md (Commit Log)│   │  │
│  │   └──────────────────────────────────────────────────────────────────────────┘   │  │
│  └──────────────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Context Pruning Engine (Aislamiento Quirúrgico de Contexto)

### 2.1 El Problema del Bloat de Contexto
Inyectar el monorepo completo, logs extensos de pruebas o historiales de conversación a un subagente provoca:
* **Alucinaciones y pérdida de foco:** El modelo pierde atención sobre los archivos específicos que debe modificar.
* **Sobrecosto FinOps:** Desperdicio de tokens en lecturas redundantes de miles de líneas irrelevantes.
* **Riesgo de contaminación cruzada:** El subagente intenta modificar archivos fuera de su especialidad (ej. un frontend intentando tocar la base de datos).

### 2.2 Reglas de Poda e Inyección
El motor de poda aplica **Inyección Quirúrgica** basada en el rol del subagente:

1. **Inyección Mínima Viable (MVI):**
   * **Contratos Compartidos (`packages/common/`):** Tipos DTOs e interfaces SSOT (siempre de solo lectura para todos los subagentes excepto Arquitectura).
   * **Scope Específico:** Únicamente los árboles de directorios autorizados en el *Subagent Briefing Contract*.
   * **Ficha del Ticket Activo:** Descripción BDD del ticket, criterios de aceptación y dependencias inmediatas.
   * **Heurísticas Previas Filtradas:** Máximo 3 a 5 lecciones aprendidas relevantes desde `.genaryth/learnings.json` correspondientes al dominio del subagente.
   * **Project-Scoped Concurrency Key:** Incorporación explícita de `project_id` en el contrato para evitar bloqueos globales entre proyectos distintos.
2. **Filtros de Exclusión Inviolables:**
   * Archivos y carpetas ignorados por defecto: `node_modules/`, `.git/`, `.next/`, `dist/`, `build/`, `cdk.out/`, `.turbo/`, `coverage/`, logs (`*.log`), archivos de lock (`pnpm-lock.yaml`, `package-lock.json`).
   * Prohibición de dumps masivos de terminal: Los logs de ejecución de pruebas o compilación deben truncarse reportando solo los errores de compilación (`stderr`) y el resumen final.
3. **Token-Budget Policy en Respuestas:**
   * Confirmaciones técnicas: 1 a 3 líneas con datos duros (archivos, Exit Code, SHA).
   * Tablas y diagnósticos extensos: Solo bajo solicitud expresa o en Gateways bloqueantes (Gate 2/3).

---

## 3. Tool Sandbox Matrix (Matriz de Permisos por Rol)

El acceso a las herramientas del entorno está estrictamente segmentado según el principio de privilegio mínimo (*Least Privilege*):

| Rol / Subagente | Lectura (leer archivo, grep) | Escritura (crear/editar archivo) | Terminal (shell) | Delegación (despacho de contrato) | Git Remote (`git push`) |
| :--- | :---: | :--- | :--- | :---: | :---: |
| **Orchestrator Lead** | Global | 🚫 **Manos Limpias:** Solo `docs/**`, `.genaryth/**`, `AGENTS.md` | Comandos de inspección, git push autorizado | ✅ Si (Obligatorio) | ✅ Si (Con HitL) |
| **subagent-architect** | Global | Solo `docs/**`, `packages/common/**`, contratos | Comandos de validación (`npx openapi-generator`, `tsc`) | ❌ No | 🚫 PROHIBIDO |
| **subagent-backend** | Global | `apps/api/**`, `packages/**` | Tests, compilación, Prisma generate local | ❌ No | 🚫 PROHIBIDO |
| **subagent-frontend** | Global | `apps/web/**`, `packages/**` | Tests, Next.js build local, Playwright component | ❌ No | 🚫 PROHIBIDO |
| **subagent-devops** | Global | `apps/*/infrastructure/**`, `.github/**`, scripts | CDK synth, CDK diff, Docker build | ❌ No | 🚫 PROHIBIDO |
| **subagent-qa** | Global | `apps/*/e2e/**`, `apps/*/tests/**`, `docs/qa/**` | Jest, Vitest, Playwright E2E | ❌ No | 🚫 PROHIBIDO |
| **subagent-secops** | Global | `docs/security/**`, políticas de seguridad | Auditorías de dependencias (`pnpm audit`, trivy) | ❌ No | 🚫 PROHIBIDO |
| **subagent-data-ai** | Global | `apps/ai-worker/**`, scripts de datos, prompts | Python/TS runner, tests de embeddings | ❌ No | 🚫 PROHIBIDO |
| **subagent-process** | Global | `docs/processes/**`, diagramas Mermaid/BPMN | Linters Markdown | ❌ No | 🚫 PROHIBIDO |
| **subagent-po** | Global | `docs/requirements/**`, `PRODUCT_SPEC_*.md` | Solo lectura / inspección de requerimientos | ❌ No | 🚫 PROHIBIDO |
| **subagent-docs** | Global | `docs/**`, `README.md`, guías de onboarding | Linters de documentación (`markdownlint`) | ❌ No | 🚫 PROHIBIDO |
| **subagent-uiux** | Global | `docs/design/**`, tokens y specs de diseño | Linters CSS/Tailwind | ❌ No | 🚫 PROHIBIDO |
| **subagent-mobile** | Global | `apps/mobile/**` | Compilación, tests, simulador | ❌ No | 🚫 PROHIBIDO |
| **subagent-sre** | Global | `infrastructure/monitoring/**`, alertas | Pruebas de estrés k6, inspección de métricas | ❌ No | 🚫 PROHIBIDO |
| **subagent-automation** | Global | Workflows n8n, scripts de automatización | Ejecución local de flows n8n (MCP tools) | ❌ No | 🚫 PROHIBIDO |

---

## 4. Policy Interceptor (Interceptor de Comandos en Runtime)

> [!NOTE]
> **Estado real:** desde M-02 `interceptor-rules.json` es la **fuente única** de comandos prohibidos y patrones de secretos; `pre-write-guard.ts`, `runner.ts` y `local-enforcer.mjs` la cargan con `rules-loader.mjs` y el self-test falla si divergen (casos `examples.block/allow` por regla y una muestra por patrón de secreto). Para añadir una regla: editarla en el JSON con sus ejemplos (y una muestra en `SECRET_SAMPLES` si es un secreto), no en el código. Ningún agente las ejecuta como hook de pre-ejecución; la protección efectiva en repos son los git hooks y `local-enforcer.mjs`. Ver `agent-adapters.md` §7.

El **Policy Interceptor** valida de forma estática cualquier instrucción antes de su ejecución en el runtime o shell del sistema.

### 4.1 Comandos Prohibidos en Seco (Hard Block - Exit Code 126)
Cualquier intento de ejecutar las siguientes expresiones detiene la ejecución inmediatamente y retorna un error de violación de política:

```bash
# 🚫 Git Anti-Chancado Violations:
git add .
git add -A
git add --all
git add *
git commit -a
git commit -am *

# 🚫 Push Safeguard Violations (Subagentes):
git push
git push origin *
git push --force*

# 🚫 Destructive Database / Infrastructure Commands:
prisma migrate reset*
drop database*
cdk deploy* (Sin autorización expresa del HitL)
rm -rf /
rm -rf ~
```

### 4.2 Verificación de Staging Quirúrgico
Antes de emitir cualquier comando `git commit`, el interceptor valida que el índice de Git contenga **exclusivamente archivos dentro del `authorized_scope`** del subagente:
```bash
# Validación de Staging por Interceptor:
UNAUTHORIZED_STAGED=$(git diff --name-only --cached | grep -v "^${AUTHORIZED_SCOPE_PATH}")
if [ -n "$UNAUTHORIZED_STAGED" ]; then
  echo "❌ [POLICY VIOLATION]: Intento de staging fuera del alcance autorizado:"
  echo "$UNAUTHORIZED_STAGED"
  exit 1
fi
```

---

## 5. State Synchronizer (Automatización de `.genaryth/state.json`)

Al finalizar con éxito una tarea, el Harness coordina la actualización transaccional del estado del proyecto:

1. **Validación de Ticket:** Comprueba que el ticket reportado coincida con el `active_ticket` asignado.
2. **Commit SHA Verification:** Confirma que el hash retornado existe en el historial local (`git rev-parse --verify [SHA]`).
3. **Actualización de Tableros:**
   * Mueve el ticket a `completed_tickets` en `.genaryth/state.json`.
   * Registra la entrada en `commit_log` con timestamp ISO y autor.
   * Marca el checklist en `docs/SPRINT_BOARD.md` conservando notas previas.
4. **Liberación de Hilo:** El hilo operativo pasa a estado `IDLE`, listo para el siguiente despacho.

**Implementación (M-05): `scripts/state-sync.mjs`.**
```bash
node scripts/state-sync.mjs --project <repo> --ticket BE-01 --sha <sha> [--author <rol>] [--message "..."] [--thread <clave>]          # dry-run: muestra el diff
node scripts/state-sync.mjs --project <repo> --ticket BE-01 --sha <sha> --apply                                                       # escribe
```
- **Dry-run por defecto.** Con errores (SHA inexistente, contrato con otro ticket, hilo inexistente, edición no verificable) no escribe nada y sale con 1.
- `state.json`: edición **quirúrgica** del texto (conserva arrays en línea, indentación y orden; los `state.json` reales no están en formato `JSON.stringify`). Añade a `completed_tickets` del hilo con ese `active_ticket` (o `--thread`), pone `active_ticket: null`, agrega la entrada a `commit_log` (`hash`, `ticket`, `author`, `message`, `timestamp`) y actualiza `updated_at` conservando su estilo (fecha o ISO). Antes de escribir comprueba que el resultado equivale al esperado.
- `docs/SPRINT_BOARD.md`: marca `- [ ] **[ID]**` como `[x]` con `(Commit \`sha\`)`, o la celda de estado de una tabla con `✅ \`sha\``. Solo toca la línea del ticket; si no la encuentra avisa y no la inventa. Una línea ya marcada con commit no se modifica.
- Contrato `.genaryth/briefings/<TICKET>.md` con frontmatter: `status` pasa a `DONE`.
- Idempotente. No hace `git add`, commit ni push (ADR-007): los archivos quedan sin commitear para staging quirúrgico del Orchestrator.

---

## 6. Pre-Write Guardrails & CLI Runner (`runner.ts`)

Para pasar de una especificación estática a un entorno ejecutable en tiempo real, el harness incluye dos componentes de software:

### 6.1 Pre-Write Guardrails Engine (`pre-write-guard.ts`)
Intercepta el contenido en memoria antes de persistir cualquier archivo a disco:
* **Secret Leak Blocker:** Escaneo heurístico regex contra claves de AWS (`AKIA...`), tokens de API (`sk-...`, Stripe, GitHub), JWTs hardcodeados y cabeceras de claves privadas (`BEGIN PRIVATE KEY`).
* **Hexagonal Boundary Enforcement:** Prohíbe dependencias de frameworks de infraestructura (`@nestjs/`, `@prisma/client`, `typeorm`) en módulos de dominio puro (`src/domain/**`).
* **Anti-Any Enforcement:** Bloquea el uso de `: any` o `<any>` en contratos DTO o interfaces tipadas.
* **RSC Boundary Guard:** Detecta fugas de hooks de cliente (`useState`, `useEffect`) dentro de Server Components de Next.js (`page.tsx`, `layout.tsx`).

### 6.1.1 Contract Lint (`scripts/contract-lint.mjs`)
Valida los Briefing Contracts de `.genaryth/briefings/`: frontmatter YAML completo (`ticket`, `project_id`, `role`, `tier`, `authorized_scope`, `quality_gate`, `base_sha`, `status`, `return_path`), valores válidos, sin `{{placeholders}}` y `authorized_scope` disjunto entre contratos `OPEN`/`CLAIMED` del mismo `project_id` (comparación por segmentos de prefijo estático; conservadora). Un solape con `depends_on` es aviso. Briefings sin frontmatter = `LEGACY` (aviso; error con `--strict`). El self-test del runner lo cubre.

### 6.3 Hook PreToolUse de Claude (`harness/hooks/claude-pretooluse.mjs`, M-03)
Aplica `interceptor-rules.json` en tiempo de ejecución a los **subagentes** de Claude. Solo actúa si la llamada trae `agent_id` y hay un `.genaryth/` subiendo desde `cwd`; el hilo principal (Orchestrator) y los repos sin `.genaryth/` quedan intactos.
- **`Bash`:** bloquea comandos prohibidos (también dentro de cadenas `&&`, `;`, `|` y con prefijo de variables de entorno).
- **`Edit`/`Write`/`MultiEdit`:** bloquea secretos en el contenido, rutas en `forbidden_write_paths` del rol y rutas fuera del `authorized_scope` del contrato activo.
- **Contrato activo:** el de `worktree == cwd`; si no, el único `CLAIMED`; si no hay forma de decidir, se omite el chequeo de scope con una nota en el log (solo comandos y secretos).
- **Modo:** `GENARYTH_HOOK_MODE=log` decide sin bloquear y registra todas las llamadas (verifica `agent_id`); `enforce` (por defecto) bloquea con exit 2 y motivo por stderr. Log JSONL en `~/.claude/logs/genaryth-pretooluse.log` (`GENARYTH_HOOK_LOG`).
- **Fail-open:** una entrada ilegible o un error interno dejan pasar la herramienta (Claude Code tampoco bloquea ante fallos del hook salvo `onFailure: "block"`).
- **Límites:** no analiza el shell (`bash -c "git push"` o scripts que lo invoquen lo evaden), no cubre herramientas MCP ni Antigravity, y no fuerza Hands-Off en el hilo principal. El self-test del runner lo prueba (decisiones y CLI).

**Instalación (nivel usuario, fase A en modo registro).** Añadir junto al `SessionStart` existente en `~/.claude/settings.json`:
```json
"PreToolUse": [{
  "matcher": "Bash|Edit|Write|MultiEdit",
  "hooks": [{ "type": "command",
    "command": "GENARYTH_HOOK_MODE=log node <ruta-a-la-skill>/genaryth-orchestrator/harness/hooks/claude-pretooluse.mjs",
    "timeout": 10 }]
}]
```
Fase B (enforcing): quitar `GENARYTH_HOOK_MODE=log` tras revisar el log con un subagente de prueba. Autochequeo: `node harness/hooks/claude-pretooluse.mjs --self-check`.

### 6.1.2 Contract Claim (`scripts/contract-claim.mjs`)
`claim` (OPEN → CLAIMED con `owner` y `worktree`) y `release` (→ OPEN). Dry-run por defecto; `--apply` escribe de forma atómica tras releer el archivo. Rechaza claims de contratos `LEGACY`, de otro owner o que solapen scopes con contratos `CLAIMED`. Cubierto por el self-test, incluida la resolución de contrato del hook por worktree.

### 6.1.3 Heuristics Select (`scripts/heuristics-select.mjs`)
Elige las 2-3 heurísticas a inyectar en el §4 del contrato. Fuentes: `references/heuristics-catalog.json` (ENTERPRISE_GLOBAL, 30 heurísticas migradas de los subagentes con sus etiquetas de `stack`) y el `.genaryth/learnings.json` del proyecto. Una heurística con stack que el proyecto no usa nunca se incluye (el stack se infiere de `tech_stack`/`stack` en `state.json` o se pasa con `--stack`); la mejor lección propia del repo ocupa siempre un hueco. Sin coincidencias devuelve vacío. Cubierto por el self-test.

### 6.1.3b Cobertura del enforcer
`local-enforcer.mjs` escanea código, configuración, scripts (`.sh`, `.py`, `.tf`) y documentación (`.md`, `.mdx`). Cada regla informa todas las líneas con coincidencia. Los falsos positivos se resuelven con `placeholder_patterns` explícitos en `interceptor-rules.json` (relleno `x` tras el prefijo, hosts `localhost`/`.invalid`/`example`, marcadores `[REDACTED]`), nunca con heurísticas amplias. Cubierto por `checkEnforcerCoverage()` en el self-test.

### 6.1.3c Config por proyecto del enforcer
`local-enforcer.mjs` lee `<proyecto>/.genaryth/project-harness-config.json` (plantilla: `templates/project-harness-config.json`). Sin archivo se comporta como antes (todo activo). Claves: `enabled`, `enforceHexagonalDomainPurity`, `enforceNoAnyInDtos`, `enforceRscBoundaries`, `blockSecretLeaks` (booleanos), `customForbiddenImports` (lista que reemplaza la lista fija de NestJS/Prisma/TypeORM/Express/Fastify) e `ignorePaths`. Una clave desconocida, un tipo incorrecto o un JSON roto hace fallar el enforcer con exit 2 y un mensaje claro. No hay perfiles por stack: los flags y `customForbiddenImports` bastan. `gitSafeguards` se admite pero lo consumen otras herramientas. Cubierto por `checkEnforcerConfig()`.

### 6.1.4 Gate local del repo (`scripts/check.sh`)
Corre el self-test del harness y `local-enforcer.mjs`. `scripts/check.sh --install` lo instala como `pre-push` de este clon (no pisa un pre-push ajeno). No hay GitHub Actions: el gate es local, por decisión del Tech Lead.

### 6.2 Multi-Agent Benchmark Runner (`runner.ts` & `harness-cli.sh`)
CLI con **dos modos que miden cosas distintas**:

| Modo | Qué ejecuta | Qué mide | Qué NO mide | Costo |
| :--- | :--- | :--- | :--- | :--- |
| `--self-test` (por defecto) | Graders sobre artefactos fijos (`GOLDEN_MOCKS`) + un control negativo (una salida mala conocida debe ser rechazada) | Que los graders funcionan | Ningún agente real. No hay juez ni nota | Cero |
| `--live` | `claude -p` (headless, sin herramientas) con el prompt del caso, luego los mismos graders sobre su salida y un juez LLM real con la rúbrica del caso | El comportamiento de un agente real frente a cada caso (muestra de 1 ejecución) | Comportamiento con herramientas reales, repos reales o varios turnos | 2 llamadas por caso |

```bash
# Prueba de los graders (rápida, gratuita)
./genaryth-orchestrator/harness/harness-cli.sh --self-test [--report]   # -> evals/GRADERS_SELFTEST_REPORT.md

# Benchmark real (cuesta tokens; usar --suite para acotar)
./genaryth-orchestrator/harness/harness-cli.sh --live --suite=CASE-05 [--model=<modelo>] --report   # -> evals/BENCHMARK_LIVE_REPORT.md
```
Exit Code 0 si todo pasa, 1 si algo falla. Ya no existe el veredicto «CERTIFIED»: el self-test dice `GRADERS OK/FAIL` y el live `PASSED/FAILED`. `--all` se conserva como alias del modo por defecto.

---

## 7. Local Project Harness Enforcer (`.genaryth/harness/`)

Para garantizar que los guardrails no dependan exclusivamente de la sesión de contexto del modelo, cada repositorio del ecosistema instanciará una contraparte local:

```
<project-root>/
├── .genaryth/
│   ├── harness/
│   │   ├── config.json          # Configuración declarativa local del proyecto
│   │   └── enforcer.mjs         # Script ejecutable de auditoría en Node ESM nativo
│   ├── state.json               # SSOT de estado, puertas y commits
│   └── learnings.json           # Heurísticas descubiertas bajo Protocolo ALF
└── package.json                 # Script "harness:check" y "harness:check:staged"
```

> [!NOTE]
> **Copias en proyectos:** `.genaryth/harness/enforcer.mjs` de cada repo es una copia autocontenida (con sus propios patrones), no lee `interceptor-rules.json` de la skill. Tras cambiar reglas hay que resincronizarlas a mano; un `harness-sync` queda como mejora aparte. `genaryth` y `kinpet` ya difieren de la versión de la skill.

### 7.1 Integración en `package.json`
Todo proyecto incorpora en su `package.json` raíz:
```json
"scripts": {
  "harness:check": "node .genaryth/harness/enforcer.mjs",
  "harness:check:staged": "node .genaryth/harness/enforcer.mjs --staged"
}
```

### 7.2 Integración en Git Hooks (`pre-commit` & CI)
- En `pre-commit`: Valida quirúrgicamente los archivos staged (`pnpm harness:check:staged`). Si detecta un secreto o una violación de arquitectura hexagonal, aborta el commit antes de registrarse en Git.
- En CI (`.github/workflows/ci.yml`): Se ejecuta como Quality Gate bloqueante en GitHub Actions.
