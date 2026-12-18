#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from './contract-lint.mjs';

/**
 * state-sync (M-05): State Synchronizer de harness-spec.md §5.
 * Tras completar un ticket: valida ticket y SHA, actualiza .genaryth/state.json
 * (completed_tickets, commit_log, libera el hilo), marca docs/SPRINT_BOARD.md y cierra el contrato.
 * Dry-run por defecto; --apply escribe. No hace git add/commit/push (ADR-007): quedan cambios sin commitear.
 *
 * Uso: state-sync.mjs --ticket BE-01 --sha <sha> [--author <rol>] [--message "..."] [--thread <clave>]
 *                      [--project <ruta>] [--apply]
 */

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findProjectRoot(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, '.genaryth'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function verifySha(root, sha) {
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function gitSubject(root, sha) {
  const r = spawnSync('git', ['-C', root, 'log', '-1', '--format=%s', sha], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

// ---------- Editor quirurgico de JSON (conserva formato, arrays en linea, orden y comentarios de estilo) ----------
export function parseSpans(raw) {
  let i = 0;
  const ws = () => { while (i < raw.length && /\s/.test(raw[i])) i++; };
  const str = () => { const st = i; i++; while (raw[i] !== '"') { if (raw[i] === '\\') i++; i++; } i++; return { type: 'string', start: st, end: i, value: JSON.parse(raw.slice(st, i)) }; };
  const val = () => {
    ws();
    const c = raw[i];
    if (c === '{') {
      const node = { type: 'object', start: i, props: [] }; i++; ws();
      if (raw[i] === '}') { i++; node.end = i; return node; }
      for (;;) {
        ws(); const k = str(); ws(); i++; // ':'
        const v = val(); node.props.push({ key: k.value, keyStart: k.start, node: v }); ws();
        if (raw[i] === ',') { i++; continue; }
        i++; node.end = i; return node;
      }
    }
    if (c === '[') {
      const node = { type: 'array', start: i, items: [] }; i++; ws();
      if (raw[i] === ']') { i++; node.end = i; return node; }
      for (;;) {
        node.items.push(val()); ws();
        if (raw[i] === ',') { i++; continue; }
        i++; node.end = i; return node;
      }
    }
    if (c === '"') return str();
    const st = i; while (i < raw.length && !/[\s,\]}]/.test(raw[i])) i++;
    return { type: 'literal', start: st, end: i };
  };
  const root = val();
  return root;
}

const lineIndent = (raw, pos) => { const ls = raw.lastIndexOf('\n', pos - 1) + 1; return raw.slice(ls).match(/^[ \t]*/)[0]; };
const prop = (obj, key) => (obj.props || []).find((p) => p.key === key);

/** Texto multilinea de `value` con `baseIndent` aplicado a las lineas siguientes a la primera. */
function fmt(value, indent, baseIndent) {
  return JSON.stringify(value, null, indent).split('\n').map((l, n) => (n === 0 ? l : baseIndent + l)).join('\n');
}

export function editArrayAppend(raw, arr, value, indent) {
  const multiline = raw.slice(arr.start, arr.end).includes('\n');
  const isObj = typeof value === 'object' && value !== null;
  if (arr.items.length === 0) {
    const base = lineIndent(raw, arr.start);
    return isObj
      ? { start: arr.start, end: arr.end, text: `[\n${base}${indent}${fmt(value, indent, base + indent)}\n${base}]` }
      : { start: arr.start, end: arr.end, text: `[${JSON.stringify(value)}]` };
  }
  const last = arr.items[arr.items.length - 1];
  if (multiline) {
    const ind = lineIndent(raw, last.start);
    return { start: last.end, end: last.end, text: `,\n${ind}${isObj ? fmt(value, indent, ind) : JSON.stringify(value)}` };
  }
  return { start: last.end, end: last.end, text: `, ${JSON.stringify(value)}` };
}

export function editObjectAddKey(raw, obj, key, value, indent) {
  const last = obj.props[obj.props.length - 1];
  const ind = lineIndent(raw, last.keyStart);
  return { start: last.node.end, end: last.node.end, text: `,\n${ind}${JSON.stringify(key)}: ${fmt(value, indent, ind)}` };
}

export const editSetValue = (node, value) => ({ start: node.start, end: node.end, text: JSON.stringify(value) });

export function applyEdits(raw, edits) {
  return [...edits].sort((a, b) => b.start - a.start || b.end - a.end).reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), raw);
}

/** Marca el ticket en el texto del tablero. Devuelve {text, changed, found, format}. */
export function markBoard(text, ticket, sha7) {
  const lines = text.split('\n');
  const id = esc(ticket);
  const listRe = new RegExp(`^(\\s*[-*]\\s+)\\[( |x|X)\\](\\s+\\*\\*\\[${id}\\]\\*\\*.*)$`);
  const rowRe = new RegExp(`^\\|(?:[^|]*\\|)*?\\s*\`?${id}\`?\\s*\\|`);
  let found = false, changed = false, format = null;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const m = L.match(listRe);
    if (m) {
      found = true; format = 'lista';
      let rest = m[3];
      if (!/Commit\s+`?[0-9a-f]{7,40}`?/i.test(rest)) rest = `${rest.replace(/\s+$/, '')} (Commit \`${sha7}\`)`;
      const out = `${m[1]}[x]${rest}`;
      if (out !== L) { lines[i] = out; changed = true; }
      break;
    }
    if (L.startsWith('|') && rowRe.test(L) && !/^\|\s*:?-{2,}/.test(L)) {
      found = true; format = 'tabla';
      const cells = L.replace(/\s+$/, '').split('|');
      // cells[0] = '' ; ultima celda real = cells[length-2]
      const k = cells.length - 2;
      let c = cells[k].trim();
      if (!(/✅/.test(c) && /`[0-9a-f]{7,40}`/i.test(c))) c = /✅/.test(c) ? `${c} \`${sha7}\`` : `✅ \`${sha7}\``; // ya marcado con commit: no se toca
      cells[k] = ` ${c} `;
      const out = cells.join('|');
      if (out !== L) { lines[i] = out; changed = true; }
      break;
    }
  }
  return { text: lines.join('\n'), changed, found, format };
}

/** Planifica los cambios sin escribir. Devuelve {errors, warnings, changes:[{file, before, after, note}]} */
export function planSync({ root, ticket, sha, author, message, thread, now = new Date() }) {
  const errors = [], warnings = [], changes = [];
  if (!root) return { errors: ['no se encontró .genaryth/ subiendo desde el directorio indicado'], warnings, changes };
  if (!ticket || !sha) return { errors: ['faltan --ticket y --sha'], warnings, changes };

  const full = verifySha(root, sha);
  if (!full) return { errors: [`el SHA "${sha}" no existe en el historial local (git rev-parse --verify)`], warnings, changes };
  const sha7 = full.slice(0, 7);

  // Contrato (opcional)
  const cfile = path.join(root, '.genaryth', 'briefings', `${ticket}.md`);
  let contract = null;
  if (fs.existsSync(cfile)) {
    const text = fs.readFileSync(cfile, 'utf8');
    const fm = parseFrontmatter(text);
    if (fm.data) {
      contract = { text, data: fm.data };
      if (fm.data.ticket && fm.data.ticket !== ticket) errors.push(`el contrato ${path.basename(cfile)} declara ticket "${fm.data.ticket}"`);
      if (fm.data.status === 'OPEN') warnings.push(`el contrato ${ticket} sigue OPEN (nadie lo reclamó); se cerrará igualmente como DONE`);
    } else if (fm.error) warnings.push(`contrato ${ticket}: ${fm.error}; no se actualiza su status`);
  }
  if (errors.length) return { errors, warnings, changes };

  // state.json
  const sfile = path.join(root, '.genaryth', 'state.json');
  if (!fs.existsSync(sfile)) {
    warnings.push('no existe .genaryth/state.json; se omite');
  } else {
    const raw = fs.readFileSync(sfile, 'utf8');
    const indent = (raw.match(/^([ \t]+)"/m) || [, '  '])[1];
    const spans = parseSpans(raw);
    const cur = JSON.parse(raw);
    const next = JSON.parse(raw);
    const edits = [];
    let released = false;
    const stamp = (() => {
      const old = prop(spans, 'updated_at');
      const v = old && old.node.type === 'string' ? old.node.value : '';
      return /^\d{4}-\d\d-\d\d$/.test(v) ? now.toISOString().slice(0, 10) : now.toISOString();
    })();

    const threadsProp = prop(spans, 'threads');
    if (threadsProp && cur.threads) {
      let key = thread || Object.keys(cur.threads).find((k) => cur.threads[k].active_ticket === ticket);
      if (key && !cur.threads[key]) { errors.push(`hilo "${key}" no existe en state.json`); key = null; }
      if (key) {
        const tn = prop(threadsProp.node, key).node;
        const t = cur.threads[key];
        const comp = prop(tn, 'completed_tickets');
        if (!(t.completed_tickets || []).includes(ticket)) {
          if (comp) edits.push(editArrayAppend(raw, comp.node, ticket, indent));
          else edits.push(editObjectAddKey(raw, tn, 'completed_tickets', [ticket], indent));
          next.threads[key].completed_tickets = [...(t.completed_tickets || []), ticket];
        }
        const act = prop(tn, 'active_ticket');
        if (act && t.active_ticket === ticket) { edits.push(editSetValue(act.node, null)); next.threads[key].active_ticket = null; }
        released = true;
      } else if (!errors.length) {
        const already = Object.values(cur.threads).some((t) => (t.completed_tickets || []).includes(ticket));
        warnings.push(already ? `${ticket} ya figura en completed_tickets` : `ningún hilo tiene ${ticket} como active_ticket; usa --thread <clave> para asignarlo`);
      }
    } else {
      warnings.push('state.json no tiene "threads"; solo se actualiza commit_log');
    }

    const entry = {
      hash: sha7,
      ticket,
      author: author || (contract && contract.data.role) || 'orchestrator',
      message: message || gitSubject(root, full),
      timestamp: now.toISOString()
    };
    const logProp = prop(spans, 'commit_log');
    const log = Array.isArray(cur.commit_log) ? cur.commit_log : [];
    if (!log.some((e) => e.ticket === ticket && String(e.hash || '').startsWith(sha7))) {
      if (logProp && logProp.node.type === 'array') edits.push(editArrayAppend(raw, logProp.node, entry, indent));
      else if (!logProp) edits.push(editObjectAddKey(raw, spans, 'commit_log', [entry], indent));
      else errors.push('commit_log existe pero no es una lista');
      next.commit_log = [...log, entry];
    }

    if (edits.length) {
      const up = prop(spans, 'updated_at');
      if (up) { edits.push(editSetValue(up.node, stamp)); next.updated_at = stamp; }
      const after = applyEdits(raw, edits);
      let ok = false;
      try { ok = JSON.stringify(JSON.parse(after)) === JSON.stringify(next); } catch { ok = false; }
      if (!ok) errors.push('no se pudo editar state.json de forma segura (el resultado no coincide con el esperado); no se escribe nada. Actualízalo a mano con las entradas del dry-run.');
      else changes.push({ file: sfile, before: raw, after, note: released ? 'completed_tickets + commit_log + hilo liberado' : 'commit_log' });
    } else if (!warnings.some((w) => /ya figura|al día/.test(w))) {
      warnings.push('state.json ya estaba al día para este ticket y SHA (sin cambios)');
    }
  }

  // SPRINT_BOARD.md
  const bfile = path.join(root, 'docs', 'SPRINT_BOARD.md');
  if (!fs.existsSync(bfile)) {
    warnings.push('no existe docs/SPRINT_BOARD.md; se omite');
  } else {
    const raw = fs.readFileSync(bfile, 'utf8');
    const r = markBoard(raw, ticket, sha7);
    if (!r.found) warnings.push(`no se encontró el ticket ${ticket} en docs/SPRINT_BOARD.md (ni lista ni tabla); no se inventa la línea`);
    else if (r.changed) changes.push({ file: bfile, before: raw, after: r.text, note: `marcado en formato ${r.format}` });
    else warnings.push(`el tablero ya marca ${ticket} con su commit`);
  }

  // Contrato -> DONE
  if (contract && contract.data.status !== 'DONE') {
    const lines = contract.text.split('\n');
    const end = lines.indexOf('---', 1);
    let ok = false;
    for (let i = 1; i < end; i++) if (/^status:\s*/.test(lines[i])) { lines[i] = 'status: DONE'; ok = true; }
    if (ok) changes.push({ file: cfile, before: contract.text, after: lines.join('\n'), note: 'status -> DONE' });
  }
  return { errors, warnings, changes, sha7 };
}

export function applyChanges(changes) {
  for (const c of changes) {
    if (c.blocked) continue;
    const tmp = `${c.file}.state-sync.tmp`;
    fs.writeFileSync(tmp, c.after);
    fs.renameSync(tmp, c.file);
  }
}

function lineDiff(a, b) {
  const A = a.split('\n'), B = b.split('\n');
  const out = [];
  const set = new Set(A);
  const setB = new Set(B);
  for (const l of A) if (!setB.has(l)) out.push(`  - ${l.slice(0, 160)}`);
  for (const l of B) if (!set.has(l)) out.push(`  + ${l.slice(0, 160)}`);
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const apply = args.includes('--apply');
  const root = findProjectRoot(get('--project') || process.cwd());
  const plan = planSync({ root, ticket: get('--ticket'), sha: get('--sha'), author: get('--author'), message: get('--message'), thread: get('--thread') });
  console.log(`state-sync ${apply ? '(--apply)' : '(dry-run)'} — ${get('--ticket') || '?'} @ ${plan.sha7 || get('--sha') || '?'} — ${root || 'sin proyecto'}`);
  for (const w of plan.warnings) console.log(`  ⚠ ${w}`);
  for (const e of plan.errors) console.log(`  ✖ ${e}`);
  for (const c of plan.changes) {
    console.log(`\n  ${path.relative(root, c.file)} — ${c.note}`);
    for (const l of lineDiff(c.before, c.after).slice(0, 40)) console.log(l);
  }
  if (plan.errors.length) { console.log('\n❌ sin cambios (hay errores)'); process.exit(1); }
  if (!apply) { console.log(`\nℹ dry-run: ${plan.changes.length} archivo(s) cambiarían. Repite con --apply para escribir.`); process.exit(0); }
  applyChanges(plan.changes);
  console.log(`\n✅ ${plan.changes.length} archivo(s) actualizado(s). Quedan SIN commitear: stagearlos de forma quirúrgica (ADR-007).`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
