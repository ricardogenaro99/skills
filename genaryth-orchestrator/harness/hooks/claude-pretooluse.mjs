#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, findSecret, matchForbiddenCommand } from '../rules-loader.mjs';
import { parseFrontmatter } from '../../scripts/contract-lint.mjs';

/**
 * Hook PreToolUse de Claude Code para subagentes Genaryth (M-03).
 *
 * Aplica SOLO si la llamada viene de un subagente (input.agent_id) Y hay un .genaryth/ subiendo desde cwd.
 * En cualquier otro caso (hilo principal/Orchestrator, repos sin .genaryth) sale con exit 0 sin hacer nada.
 *
 * Reglas: comandos prohibidos y secretos (interceptor-rules.json via rules-loader), y para Edit/Write/MultiEdit
 * que la ruta caiga dentro del authorized_scope del contrato activo y fuera de los forbidden_write_paths del rol.
 *
 * Modo: GENARYTH_HOOK_MODE=log  -> decide pero NO bloquea; registra (incluye llamadas del hilo principal).
 *       GENARYTH_HOOK_MODE=enforce (por defecto) -> exit 2 + motivo por stderr.
 * Log: GENARYTH_HOOK_LOG (por defecto ~/.claude/logs/genaryth-pretooluse.log), JSONL.
 * Fail-open: si el script falla, la herramienta pasa (Claude Code no bloquea por errores del hook).
 * Autochequeo: claude-pretooluse.mjs --self-check
 */

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export function findGenarythRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, '.genaryth'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** glob -> RegExp sobre ruta relativa con "/". "dir/" y "dir" sin comodines = prefijo de directorio. */
export function globToRegExp(glob) {
  let g = glob.replace(/^\.\//, '');
  if (!/[*?[\]{}]/.test(g)) g = g.replace(/\/$/, '') + '/**';
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function readContracts(root) {
  const dir = path.join(root, '.genaryth', 'briefings');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md') || f.endsWith('.result.md')) continue;
    const fm = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (fm.data) out.push(fm.data);
  }
  return out;
}

/** Contrato activo: worktree == cwd; si no, el unico CLAIMED; si no, null (scope no verificable). */
export function resolveContract(root, cwd) {
  const claimed = readContracts(root).filter((c) => c.status === 'CLAIMED');
  const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const here = real(cwd || root);
  const byWt = claimed.filter((c) => c.worktree && (here + path.sep).startsWith(real(path.resolve(root, c.worktree)) + path.sep));
  if (byWt.length === 1) return { contract: byWt[0], via: 'worktree' };
  if (claimed.length === 1) return { contract: claimed[0], via: 'single-claimed' };
  return { contract: null, via: claimed.length ? 'ambiguous' : 'none' };
}

function commandSegments(cmd) {
  return cmd.split(/&&|\|\||;|\||\n/).map((s) => s.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, '').replace(/^(?:sudo|command|time)\s+/, '')).filter(Boolean);
}

function writtenContents(tool, input) {
  if (tool === 'Write') return [input.content || ''];
  if (tool === 'Edit') return [input.new_string || ''];
  if (tool === 'MultiEdit') return (input.edits || []).map((e) => e.new_string || '');
  return [];
}

/** Devuelve {action:'allow'|'block', reason?, notes[], active}. No toca el disco salvo lectura. */
export function decide(input, rules) {
  const notes = [];
  const root = findGenarythRoot(input.cwd);
  const subagent = Boolean(input.agent_id);
  if (!subagent || !root) return { action: 'allow', notes, active: false, subagent, root };

  const tool = input.tool_name;
  const ti = input.tool_input || {};
  const block = (reason) => ({ action: 'block', reason: `[GENARYTH HARNESS] ${reason}`, notes, active: true, subagent, root });

  if (tool === 'Bash') {
    for (const seg of commandSegments(ti.command || '')) {
      const hit = matchForbiddenCommand(rules, seg);
      if (hit) return block(`${hit.errorCode}: ${hit.reason} (comando: "${seg}")`);
    }
  }

  if (WRITE_TOOLS.has(tool)) {
    for (const content of writtenContents(tool, ti)) {
      for (const s of rules.secrets) {
        if (findSecret(s, content)) return block(`SECRET_LEAK (${s.name}): los secretos se inyectan por AWS Secrets Manager o variables de entorno, no en código.`);
      }
    }
    const target = ti.file_path || ti.notebook_path;
    if (target) {
      const rel = path.relative(root, path.resolve(input.cwd || root, target)).split(path.sep).join('/');
      const { contract, via } = resolveContract(root, input.cwd);
      if (!contract) {
        notes.push(`scope no verificable (${via}): solo se aplicaron reglas de comandos y secretos`);
      } else {
        const forbidden = (rules.roles[contract.role] || {}).forbidden_write_paths || [];
        const f = forbidden.find((g) => globToRegExp(g).test(rel));
        if (f) return block(`WRITE_FORBIDDEN: ${rel} está en forbidden_write_paths de ${contract.role} (${f}).`);
        const inScope = (contract.authorized_scope || []).some((g) => globToRegExp(g).test(rel));
        if (!inScope) return block(`OUT_OF_SCOPE: ${rel} está fuera del authorized_scope de ${contract.ticket} (${(contract.authorized_scope || []).join(', ')}).`);
      }
    }
  }
  return { action: 'allow', notes, active: true, subagent, root };
}

function logLine(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...obj }) + '\n');
  } catch { /* el log nunca debe romper el hook */ }
}

function main() {
  const mode = (process.env.GENARYTH_HOOK_MODE || 'enforce').toLowerCase();
  const logFile = process.env.GENARYTH_HOOK_LOG || path.join(os.homedir(), '.claude', 'logs', 'genaryth-pretooluse.log');

  if (process.argv.includes('--self-check')) {
    const rules = loadRules();
    const r = decide({ agent_id: 'x', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'git push' } }, rules);
    const rootFound = Boolean(findGenarythRoot(process.cwd()));
    console.log(`reglas: ${rules.commands.length} comandos, ${rules.secrets.length} secretos; .genaryth en cwd: ${rootFound}; "git push" de subagente -> ${rootFound ? r.action : 'inactivo (sin .genaryth)'}; modo: ${mode}`);
    process.exit(0);
  }

  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8'));
  } catch (e) {
    console.error(`[GENARYTH HARNESS] entrada ilegible, se deja pasar (${e.message})`);
    process.exit(0);
  }
  let result;
  try {
    result = decide(input, loadRules());
  } catch (e) {
    console.error(`[GENARYTH HARNESS] error interno, se deja pasar (${e.message})`);
    process.exit(0);
  }

  if (mode === 'log') {
    logLine(logFile, { tool: input.tool_name, agent_id_present: Boolean(input.agent_id), agent_type: input.agent_type || null, cwd: input.cwd, active: result.active, decision: result.action === 'block' ? 'would_block' : 'allow', reason: result.reason || null, notes: result.notes });
    process.exit(0);
  }
  if (result.action === 'block') {
    logLine(logFile, { tool: input.tool_name, agent_type: input.agent_type || null, cwd: input.cwd, decision: 'block', reason: result.reason });
    console.error(result.reason);
    process.exit(2);
  }
  process.exit(0);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
