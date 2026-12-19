import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Cargador único de reglas del harness (M-02).
 * Fuente: interceptor-rules.json. Lo usan pre-write-guard.ts, runner.ts y local-enforcer.mjs.
 * JS puro y sin dependencias para que cualquier agente o proyecto pueda copiarlo.
 */

export const DEFAULT_RULES_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'interceptor-rules.json');

function fail(rulesPath, msg) {
  throw new Error(`[rules-loader] ${rulesPath}: ${msg}`);
}

function compile(rulesPath, where, source, flags) {
  try {
    return new RegExp(source, flags || '');
  } catch (e) {
    fail(rulesPath, `${where}: regex inválida /${source}/ (${e.message})`);
  }
}

export function loadRules(rulesPath = DEFAULT_RULES_PATH) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  } catch (e) {
    fail(rulesPath, `no se pudo leer o parsear el JSON (${e.message})`);
  }
  if (!Array.isArray(raw.forbidden_global_patterns)) fail(rulesPath, 'falta forbidden_global_patterns[]');
  if (!Array.isArray(raw.secret_patterns)) fail(rulesPath, 'falta secret_patterns[]');

  const commands = raw.forbidden_global_patterns.map((r, i) => {
    for (const k of ['pattern', 'reason', 'error_code', 'severity']) {
      if (typeof r[k] !== 'string' || !r[k]) fail(rulesPath, `forbidden_global_patterns[${i}] sin campo "${k}"`);
    }
    return {
      pattern: compile(rulesPath, `forbidden_global_patterns[${i}]`, r.pattern, r.flags),
      reason: r.reason,
      errorCode: r.error_code,
      severity: r.severity,
      examples: r.examples || { block: [], allow: [] }
    };
  });

  const secrets = raw.secret_patterns.map((r, i) => {
    for (const k of ['name', 'pattern', 'severity']) {
      if (typeof r[k] !== 'string' || !r[k]) fail(rulesPath, `secret_patterns[${i}] sin campo "${k}"`);
    }
    return {
      name: r.name,
      pattern: compile(rulesPath, `secret_patterns[${i}]`, r.pattern, r.flags),
      severity: r.severity,
      placeholders: (r.placeholder_patterns || []).map((p, j) => compile(rulesPath, `secret_patterns[${i}].placeholder_patterns[${j}]`, p, 'i'))
    };
  });

  return { version: raw.version, commands, secrets, roles: raw.roles || {}, raw };
}

/** Devuelve el primer match de secreto no-placeholder de `content`, o null. */
export function findSecret(secretRule, content) {
  const m = content.match(secretRule.pattern);
  if (!m) return null;
  if (secretRule.placeholders.some((p) => p.test(m[0]))) return null;
  return m[0];
}

/** Devuelve el numero de linea (1-based) de cada coincidencia real (sin placeholders) de la regla. */
export function findSecretLines(secretRule, content) {
  const re = new RegExp(secretRule.pattern.source, secretRule.pattern.flags.replace('g', '') + 'g');
  const lines = [];
  let m;
  while ((m = re.exec(content)) !== null) {
    if (m[0] === '') { re.lastIndex++; continue; }
    if (secretRule.placeholders.some((p) => p.test(m[0]))) continue;
    lines.push(content.slice(0, m.index).split('\n').length);
  }
  return lines;
}

/** Devuelve la primera regla de comando que bloquea `command`, o null. */
export function matchForbiddenCommand(rules, command) {
  const trimmed = command.trim();
  return rules.commands.find((c) => c.pattern.test(trimmed)) || null;
}
