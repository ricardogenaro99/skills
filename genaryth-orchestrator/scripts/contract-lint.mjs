#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * contract-lint (M-06): valida los Briefing Contracts persistidos en .genaryth/briefings/.
 *  - frontmatter YAML completo y con valores validos
 *  - sin {{placeholders}} sin rellenar
 *  - authorized_scope disjunto entre contratos abiertos (OPEN/CLAIMED) del mismo project_id
 * Los briefings sin frontmatter se reportan como LEGACY (aviso); con --strict son error.
 * JS puro y sin dependencias. Uso: contract-lint.mjs [--dir <carpeta>] [--strict] [archivo.md ...]
 */

export const REQUIRED = ['ticket', 'project_id', 'role', 'tier', 'authorized_scope', 'quality_gate', 'base_sha', 'status', 'return_path'];
export const TIERS = ['HIGH', 'MEDIUM', 'LOW'];
export const STATUSES = ['OPEN', 'CLAIMED', 'DONE'];
const LIST_FIELDS = new Set(['authorized_scope', 'quality_gate', 'depends_on']);
const GLOB_CHARS = /[*?[\]{}]/;

/** Extrae y parsea el frontmatter. Devuelve {data} | {legacy:true} | {error}. Subconjunto de YAML: clave: valor, listas "- x" y "[a, b]". */
export function parseFrontmatter(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0].trim() !== '---') return { legacy: true };
  const end = lines.indexOf('---', 1);
  if (end === -1) return { error: 'frontmatter sin cierre (falta la segunda línea ---)' };
  const data = {};
  let current = null;
  const unq = (v) => v.trim().replace(/^(['"])(.*)\1$/, '$2');
  for (let n = 1; n < end; n++) {
    const raw = lines[n];
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const item = raw.match(/^\s+-\s+(.*)$/);
    if (item) {
      if (!current || !Array.isArray(data[current])) return { error: `línea ${n + 1}: elemento de lista sin clave de lista previa` };
      data[current].push(unq(item[1]));
      continue;
    }
    const kv = raw.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
    if (!kv) return { error: `línea ${n + 1}: YAML no soportado ("${raw.trim()}")` };
    const [, key, val] = kv;
    current = key;
    if (val === '') data[key] = [];
    else if (val.startsWith('[') && val.endsWith(']')) data[key] = val.slice(1, -1).split(',').map(unq).filter(Boolean);
    else if (/^[|>&*!{]/.test(val)) return { error: `línea ${n + 1}: construcción YAML no soportada ("${val}")` };
    else data[key] = unq(val.replace(/\s+#.*$/, ''));
  }
  for (const k of Object.keys(data)) {
    if (LIST_FIELDS.has(k) && !Array.isArray(data[k])) data[k] = [data[k]];
  }
  return { data };
}

/** Segmentos estaticos de un glob (hasta el primer segmento con comodin). */
function staticSegments(glob) {
  const out = [];
  for (const seg of glob.replace(/^\.\//, '').split('/').filter(Boolean)) {
    if (GLOB_CHARS.test(seg)) break;
    out.push(seg);
  }
  return out;
}

/** Dos globs se solapan si el prefijo estatico de uno es prefijo (por segmentos) del otro. Conservador. */
export function globsOverlap(a, b) {
  const sa = staticSegments(a);
  const sb = staticSegments(b);
  const n = Math.min(sa.length, sb.length);
  for (let i = 0; i < n; i++) if (sa[i] !== sb[i]) return false;
  return true;
}

/** entries: [{file, text}]. Devuelve {errors, warnings, legacy, ok}. */
export function lintContracts(entries, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  const legacy = [];
  const parsed = [];

  for (const { file, text } of entries) {
    const name = path.basename(file);
    const fm = parseFrontmatter(text);
    if (fm.legacy) {
      legacy.push(name);
      (strict ? errors : warnings).push(`${name}: LEGACY (sin frontmatter YAML)${strict ? ' — --strict' : ''}`);
      continue;
    }
    if (fm.error) { errors.push(`${name}: ${fm.error}`); continue; }
    const d = fm.data;
    const err = (m) => errors.push(`${name}: ${m}`);

    for (const k of REQUIRED) {
      const v = d[k];
      if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) err(`falta el campo obligatorio "${k}"`);
    }
    if (d.tier && !TIERS.includes(d.tier)) err(`tier "${d.tier}" inválido (use ${TIERS.join('|')})`);
    if (d.status && !STATUSES.includes(d.status)) err(`status "${d.status}" inválido (use ${STATUSES.join('|')})`);
    if (d.ticket && d.ticket !== name.replace(/\.md$/, '')) err(`ticket "${d.ticket}" no coincide con el nombre del archivo`);
    if (d.base_sha && !/^[0-9a-f]{7,40}$/i.test(d.base_sha) && !/\{\{.*\}\}/.test(d.base_sha)) err(`base_sha "${d.base_sha}" no parece un SHA`);
    const ph = text.match(/\{\{[A-Z0-9_]+\}\}/g);
    if (ph) err(`placeholders sin rellenar: ${[...new Set(ph)].join(', ')}`);
    parsed.push({ name, d });
  }

  const open = parsed.filter((p) => ['OPEN', 'CLAIMED'].includes(p.d.status) && Array.isArray(p.d.authorized_scope));
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const A = open[i], B = open[j];
      if (A.d.project_id !== B.d.project_id) continue;
      const hit = [];
      for (const ga of A.d.authorized_scope) for (const gb of B.d.authorized_scope) if (globsOverlap(ga, gb)) hit.push(`${ga} ↔ ${gb}`);
      if (!hit.length) continue;
      const dep = (A.d.depends_on || []).includes(B.d.ticket) || (B.d.depends_on || []).includes(A.d.ticket);
      (dep ? warnings : errors).push(
        `${A.name} y ${B.name}: authorized_scope solapado (${hit.join('; ')})${dep ? ' — van en secuencia por depends_on' : ': despacho en paralelo prohibido; hacerlos secuenciales o separar los scopes'}`
      );
    }
  }
  return { errors, warnings, legacy, ok: errors.length === 0, checked: entries.length };
}

function collect(args) {
  const files = [];
  const dirIdx = args.indexOf('--dir');
  const dir = dirIdx >= 0 ? args[dirIdx + 1] : null;
  const explicit = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dir');
  const targets = explicit.length ? explicit : [dir || path.join(process.cwd(), '.genaryth/briefings')];
  for (const t of targets) {
    if (!fs.existsSync(t)) { console.error(`No existe: ${t}`); process.exit(2); }
    if (fs.statSync(t).isDirectory()) {
      for (const f of fs.readdirSync(t).sort()) if (f.endsWith('.md') && !f.endsWith('.result.md')) files.push(path.join(t, f));
    } else files.push(t);
  }
  return files.map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const entries = collect(args);
  const r = lintContracts(entries, { strict: args.includes('--strict') });
  console.log(`contract-lint: ${r.checked} contrato(s), ${r.legacy.length} LEGACY, ${r.errors.length} error(es), ${r.warnings.length} aviso(s)`);
  for (const w of r.warnings) console.log(`  ⚠ ${w}`);
  for (const e of r.errors) console.log(`  ✖ ${e}`);
  console.log(r.ok ? '✅ contract-lint OK' : '❌ contract-lint FALLÓ');
  process.exit(r.ok ? 0 : 1);
}
