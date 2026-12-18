#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * heuristics-select (M-07): elige las 2-3 heurísticas relevantes para inyectar en el §4 del Briefing Contract.
 * Fuentes: catálogo de la skill (references/heuristics-catalog.json, ENTERPRISE_GLOBAL) y
 *          .genaryth/learnings.json del proyecto (PROJECT_LOCAL / CROSS_PROJECT).
 * Prioridad: coincidencia de stack > heurística del proyecto > genérica (sin stack) > más reciente.
 * Si el proyecto tiene lecciones propias de esa área, la mejor ocupa siempre un hueco.
 * Una heurística con stack cuya etiqueta primaria (stack[0]) el proyecto no usa NO se incluye (no se rellena con irrelevantes);
 * las etiquetas siguientes solo aportan puntaje.
 *
 * Uso: heuristics-select.mjs --area backend [--stack nestjs,prisma] [--project <ruta>] [--limit 3] [--format md|json]
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CATALOG_PATH = path.resolve(HERE, '../references/heuristics-catalog.json');

// Cómo reconocer cada etiqueta de stack en el texto libre de state.json (tech_stack)
const ALIASES = {
  postgres: /postgres|postgre|neon|supabase|aurora/,
  'aws-cdk': /\bcdk\b/,
  apigateway: /api[ -]?gateway/,
  lambda: /lambda/,
  'aws-lambda': /lambda/,
  aws: /\baws\b|amazon/,
  nodejs: /node\.?js|\bnode\b/,
  monorepo: /monorepo|workspaces|turbo|pnpm/,
  turborepo: /turbo/,
  'react-native': /react[ -]?native|expo/,
  nextjs: /next\.?js/,
  nestjs: /nest\.?js/,
  ssm: /\bssm\b|parameter store/
};

export function stackMatcher(tag) {
  return ALIASES[tag] || new RegExp(tag.replace(/-/g, '[ -]?'));
}

export function inferStack(projectRoot, tags) {
  if (!projectRoot) return [];
  const f = path.join(projectRoot, '.genaryth', 'state.json');
  if (!fs.existsSync(f)) return [];
  let ts;
  try {
    const st = JSON.parse(fs.readFileSync(f, 'utf8'));
    ts = JSON.stringify({ tech_stack: st.tech_stack || {}, stack: st.stack || '' }).toLowerCase(); // state.json usa tech_stack (objeto) o stack (texto)
  } catch { return []; }
  return [...new Set(tags)].filter((t) => stackMatcher(t).test(ts));
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

export function loadCandidates({ project, catalogPath = CATALOG_PATH }) {
  const out = [];
  const cat = readJson(catalogPath);
  for (const h of (cat && cat.heuristics) || []) {
    out.push({ id: h.id, areas: h.areas || [], stack: h.stack || [], title: h.title, rule: h.rule, origin: 'catalog', ts: '' });
  }
  if (project) {
    const l = readJson(path.join(project, '.genaryth', 'learnings.json'));
    for (const h of (l && l.heuristics) || []) {
      out.push({ id: h.id, areas: [h.area], stack: h.stack || [], title: h.context || h.id, rule: h.rule || h.finding || '', origin: 'project', ts: h.timestamp || '' });
    }
  }
  return out;
}

/** Devuelve las mejores `limit` heurísticas para `area` y `stack`. */
export function selectHeuristics({ area, stack = [], project, limit = 3, catalogPath }) {
  const have = new Set(stack);
  const scored = [];
  for (const c of loadCandidates({ project, catalogPath })) {
    if (!c.areas.includes(area)) continue;
    const matched = c.stack.filter((t) => have.has(t)).length;
    if (c.stack.length > 0 && !have.has(c.stack[0])) continue; // la etiqueta primaria (stack[0]) es requisito; las demas solo suman puntaje
    const score = matched * 3 + (c.origin === 'project' ? 2 : 0) + (c.stack.length === 0 ? 1 : 0);
    scored.push({ ...c, score });
  }
  scored.sort((a, b) => b.score - a.score || String(b.ts).localeCompare(String(a.ts)) || a.id.localeCompare(b.id));
  // Siempre un hueco para la mejor lección del propio proyecto, si existe (lo más específico).
  const bestProject = scored.find((c) => c.origin === 'project');
  const top = scored.slice(0, limit);
  if (bestProject && !top.includes(bestProject) && limit > 1) top[top.length - 1] = bestProject;
  return top;
}

export function formatMarkdown(items) {
  if (!items.length) return '_Sin heurísticas relevantes para este proyecto/área (no se inyecta nada)._';
  return items.map((h) => `- **[${h.id}] ${h.title}** — ${h.rule.replace(/^\*\*[^*]+\*\*:?\s*/, '')}`).join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const area = get('--area');
  if (!area) { console.error('Falta --area (backend, devops, frontend, architect, ...)'); process.exit(2); }
  const project = get('--project');
  let stack = (get('--stack') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!stack.length && project) {
    const tags = loadCandidates({ project }).flatMap((c) => c.stack);
    stack = inferStack(project, tags);
  }
  const items = selectHeuristics({ area, stack, project, limit: Number(get('--limit') || 3) });
  if (get('--format') === 'json') console.log(JSON.stringify({ area, stack, items }, null, 2));
  else console.log(formatMarkdown(items));
  console.error(`# area=${area} stack=[${stack.join(', ')}] -> ${items.length} heurística(s)`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main();
