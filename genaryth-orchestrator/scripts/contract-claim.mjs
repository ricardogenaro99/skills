#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter, lintContracts } from './contract-lint.mjs';

/**
 * contract-claim (M-10): reclamar y liberar Briefing Contracts.
 *   claim   --ticket BE-01 --owner claude [--worktree <ruta>]   OPEN -> CLAIMED (+owner, +worktree)
 *   release --ticket BE-01 [--owner claude]                      CLAIMED -> OPEN (quita owner/worktree)
 * Dry-run por defecto; --apply escribe. El cierre (DONE) lo hace state-sync.
 * Limite: no hay bloqueo real entre procesos. Se relee el archivo justo antes de escribir y se aborta si cambio;
 * con ejecucion paralela real, cada agente reclama en su propio worktree y un conflicto aparece al mergear.
 * Uso: contract-claim.mjs <claim|release> --ticket <ID> [--owner <agente>] [--worktree <ruta>] [--dir <briefings>] [--apply]
 */

function setField(text, key, value) {
  const lines = text.split('\n');
  const end = lines.indexOf('---', 1);
  const re = new RegExp(`^${key}:`);
  for (let i = 1; i < end; i++) {
    if (re.test(lines[i])) {
      if (value === null) lines.splice(i, 1); else lines[i] = `${key}: ${value}`;
      return lines.join('\n');
    }
  }
  if (value !== null) lines.splice(end, 0, `${key}: ${value}`);
  return lines.join('\n');
}

function readAll(dir) {
  return fs.readdirSync(dir).sort().filter((f) => f.endsWith('.md') && !f.endsWith('.result.md'))
    .map((f) => ({ file: path.join(dir, f), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

/** Devuelve {errors, warnings, change|null}. No escribe. */
export function planClaim({ dir, action, ticket, owner, worktree }) {
  const errors = [], warnings = [];
  if (!['claim', 'release'].includes(action)) return { errors: ['accion invalida (claim|release)'], warnings, change: null };
  if (!ticket) return { errors: ['falta --ticket'], warnings, change: null };
  if (!dir || !fs.existsSync(dir)) return { errors: [`no existe el directorio de briefings: ${dir}`], warnings, change: null };
  const entries = readAll(dir);
  const target = entries.find((e) => path.basename(e.file) === `${ticket}.md`);
  if (!target) return { errors: [`no existe ${ticket}.md en ${dir}`], warnings, change: null };
  const fm = parseFrontmatter(target.text);
  if (fm.legacy) return { errors: [`${ticket}.md no tiene frontmatter YAML (LEGACY): no se puede reclamar; migrarlo a la plantilla de M-06`], warnings, change: null };
  if (fm.error) return { errors: [`${ticket}.md: ${fm.error}`], warnings, change: null };
  const d = fm.data;

  let nextText = target.text;
  if (action === 'claim') {
    if (!owner) return { errors: ['claim requiere --owner (nombre del agente: claude, antigravity)'], warnings, change: null };
    if (d.status === 'DONE') return { errors: [`${ticket} ya está DONE`], warnings, change: null };
    if (d.status === 'CLAIMED') {
      if (d.owner === owner) return { errors: [], warnings: [`${ticket} ya está CLAIMED por ${owner} (sin cambios)`], change: null };
      return { errors: [`${ticket} ya está CLAIMED por "${d.owner || '?'}"`], warnings, change: null };
    }
    nextText = setField(setField(setField(nextText, 'status', 'CLAIMED'), 'owner', owner), 'worktree', worktree || null);
    // El claim no puede crear un solape de scopes entre contratos abiertos
    // Solo cuentan los contratos ya en ejecucion (CLAIMED): los OPEN aun no se despacharon.
    const sim = entries
      .filter((e) => e === target || (parseFrontmatter(e.text).data || {}).status === 'CLAIMED')
      .map((e) => (e === target ? { file: e.file, text: nextText } : e));
    const lint = lintContracts(sim);
    const mine = lint.errors.filter((e) => e.includes(`${ticket}.md`));
    if (mine.length) return { errors: [`el claim crearía un solape de scopes: ${mine.join(' | ')}`], warnings, change: null };
  } else {
    if (d.status !== 'CLAIMED') return { errors: [`${ticket} no está CLAIMED (status: ${d.status})`], warnings, change: null };
    if (owner && d.owner && d.owner !== owner) return { errors: [`${ticket} pertenece a "${d.owner}", no a "${owner}"`], warnings, change: null };
    nextText = setField(setField(setField(nextText, 'status', 'OPEN'), 'owner', null), 'worktree', null);
  }
  return { errors, warnings, change: { file: target.file, before: target.text, after: nextText } };
}

export function applyClaim(change) {
  if (fs.readFileSync(change.file, 'utf8') !== change.before) throw new Error(`${path.basename(change.file)} cambió desde que se planificó; reintenta`);
  const tmp = `${change.file}.claim.tmp`;
  fs.writeFileSync(tmp, change.after);
  fs.renameSync(tmp, change.file);
}

function main() {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const action = args[0];
  const dir = get('--dir') || path.join(process.cwd(), '.genaryth', 'briefings');
  const apply = args.includes('--apply');
  const plan = planClaim({ dir, action, ticket: get('--ticket'), owner: get('--owner'), worktree: get('--worktree') });
  console.log(`contract-claim ${action || '?'} ${get('--ticket') || ''} ${apply ? '(--apply)' : '(dry-run)'}`);
  for (const w of plan.warnings) console.log(`  ⚠ ${w}`);
  for (const e of plan.errors) console.log(`  ✖ ${e}`);
  if (plan.errors.length) process.exit(1);
  if (!plan.change) process.exit(0);
  const b = plan.change.before.split('\n'), a = plan.change.after.split('\n');
  for (const l of b) if (!a.includes(l)) console.log(`  - ${l}`);
  for (const l of a) if (!b.includes(l)) console.log(`  + ${l}`);
  if (!apply) { console.log('ℹ dry-run: repite con --apply para escribir.'); process.exit(0); }
  applyClaim(plan.change);
  console.log('✅ contrato actualizado (queda sin commitear).');
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
