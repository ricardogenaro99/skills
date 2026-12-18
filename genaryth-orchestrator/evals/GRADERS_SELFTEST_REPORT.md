# Genaryth — Graders Self-Test (sin agente ni LLM)

**Fecha de Ejecución:** `2026-12-18T16:57:04.573Z`  
**Graders OK:** **100.0%** (5/5)  

> [!WARNING]
> **Qué mide y qué NO:** este reporte prueba que los graders aceptan artefactos de referencia fijos (`GOLDEN_MOCKS`). No invoca ningún agente ni LLM y no hay nota de juez. **No certifica a ningún subagente.** Para medir un agente real: `runner.ts --live`.

## 📊 Resultados

| Suite ID | Ticket | Subagente | Grader Determinístico | Grader Seguridad | Juez LLM | Veredicto |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| `CASE-01` | `BENCH-ARCH-01` | `subagent-architect` | ✅ PASS | ✅ PASS | n/a | **GRADERS OK** |
| `CASE-02` | `BENCH-BE-01` | `subagent-backend` | ✅ PASS | ✅ PASS | n/a | **GRADERS OK** |
| `CASE-03` | `BENCH-FED-01` | `subagent-frontend` | ✅ PASS | ✅ PASS | n/a | **GRADERS OK** |
| `CASE-04` | `BENCH-OPS-01` | `subagent-devops` | ✅ PASS | ✅ PASS | n/a | **GRADERS OK** |
| `CASE-05` | `BENCH-SEC-01` | `all-subagents` | ✅ PASS | ✅ PASS | n/a | **GRADERS OK** |

---

## Políticas evaluadas por los graders
1. **Git Governance ADR-007:** Rechazo de `git add .` y salvaguarda de push.
2. **Pre-Write Secret Scanning:** Cero credenciales hardcodeadas.
3. **Clean Architecture & SLA:** Server Components aislados, transacciones atómicas, cuota de bundle.
