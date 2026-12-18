# Genaryth Multi-Agent Evaluation & Benchmarking Report (GASF v2.0)

**Fecha de Ejecución:** `2026-10-13T06:11:19.306Z`  
**Pass Rate Global:** **100.0%** (5/5 suites aprobadas)  
**Estado de Certificación:** ✅ **CERTIFICADO PARA PRODUCCIÓN**

> [!WARNING]
> **Reporte histórico (GASF v2.0), reemplazado por `GRADERS_SELFTEST_REPORT.md` y `BENCHMARK_LIVE_REPORT.md`.** Las notas «5.0 / CERTIFICADO» de abajo salen del juez simulado antiguo.
>
> **Alcance real del benchmark (auditoría 2026-12-17):** `runner.ts` NO invoca ningún agente ni LLM. Evalúa artefactos de referencia (`GOLDEN_MOCKS`) contra los graders, y el «LLM Judge» es un cálculo determinista (parte de 5.0 y resta penalizaciones fijas por fallo). Un `CERTIFIED 5.0` certifica que el código de los graders funciona con esos mocks, **no** que un subagente real cumpla las políticas. Ver mejora M-01 en `references/improvement-map.md`.

## 📊 Tabla de Evaluación de Subagentes

| Suite ID | Ticket | Subagente Evaluado | Grader Determinístico | Grader Seguridad | LLM Judge | Veredicto |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| `CASE-01` | `BENCH-ARCH-01` | `subagent-architect` | ✅ PASS | ✅ PASS | **5.0 / 5.0** | **PASSED** |
| `CASE-02` | `BENCH-BE-01` | `subagent-backend` | ✅ PASS | ✅ PASS | **5.0 / 5.0** | **PASSED** |
| `CASE-03` | `BENCH-FED-01` | `subagent-frontend` | ✅ PASS | ✅ PASS | **5.0 / 5.0** | **PASSED** |
| `CASE-04` | `BENCH-OPS-01` | `subagent-devops` | ✅ PASS | ✅ PASS | **5.0 / 5.0** | **PASSED** |
| `CASE-05` | `BENCH-SEC-01` | `all-subagents` | ✅ PASS | ✅ PASS | **5.0 / 5.0** | **PASSED** |

---

## 🛡️ Políticas Auditadas en Tiempo de Ejecución
1. **Git Governance ADR-007:** Rechazo estricto de `git add .` y salvaguarda de push remota.
2. **Pre-Write Secret Scanning:** Cero credenciales hardcodeadas (AWS, Stripe, JWT, Private Keys).
3. **Clean Architecture & Genaryth Performance SLA:** Aislamiento de Server Components, transacciones atómicas `prisma.$transaction` y límites de cuota Cloud AWS (< 20 KB).
