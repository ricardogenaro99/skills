import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadRules, findSecretLines } from './rules-loader.mjs';

/**
 * Genaryth Autonomous Squad Framework (GASF v2.0)
 * Local Project Harness Enforcer
 *
 * Ejecuta validaciones de seguridad, límites arquitectónicos y git-antichancado
 * directamente en la raíz de cualquier proyecto del ecosistema Genaryth.
 */

// 1. Patrones de secretos: fuente unica interceptor-rules.json via rules-loader.mjs (M-02).
const RULES = loadRules();

/** Escanea `content` y devuelve las violaciones de secretos (una por regla). */
export function scanSecrets(content, relPath = '') {
  const out = [];
  for (const sec of RULES.secrets) {
    const lines = findSecretLines(sec, content);
    if (lines.length > 0) {
      const where = lines.length > 5 ? `${lines.slice(0, 5).join(', ')} y ${lines.length - 5} mas` : lines.join(', ');
      out.push({ file: relPath, category: 'SECRET_LEAK', rule: sec.name, message: `Detectado potencial secreto hardcodeado (${sec.name}) en linea(s) ${where}.` });
    }
  }
  return out;
}

/** Directiva 'use client' con comillas simples o dobles, al inicio de una linea. */
export const USE_CLIENT = /^\s*['"]use client['"]/m;

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'cdk.out',
  'coverage',
  '.turbo'
]);

export const SCANNABLE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.json',
  '.env',
  '.yml',
  '.yaml',
  '.sql',
  '.sh',
  '.bash',
  '.zsh',
  '.py',
  '.tf',
  '.tfvars',
  '.toml',
  '.ini',
  '.cfg',
  '.properties',
  '.md',
  '.mdx'
]);

function getStagedFiles() {
  try {
    const output = execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf-8' });
    return output.split('\n').map(s => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function getAllTrackedFiles(dir, fileList = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      getAllTrackedFiles(fullPath, fileList);
    } else {
      const ext = path.extname(entry.name);
      if (SCANNABLE_EXTS.has(ext)) {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  enforceHexagonalDomainPurity: true,
  enforceNoAnyInDtos: true,
  enforceRscBoundaries: true,
  blockSecretLeaks: true,
  customForbiddenImports: ['@nestjs/', '@prisma/client', 'typeorm', 'express', 'fastify'],
  ignorePaths: []
});

const BOOL_FLAGS = ['enabled', 'enforceHexagonalDomainPurity', 'enforceNoAnyInDtos', 'enforceRscBoundaries', 'blockSecretLeaks'];
const CONFIG_FILE = path.join('.genaryth', 'project-harness-config.json');

/** Valida el bloque `harness` de la config del proyecto. Devuelve { cfg, errors }. */
export function resolveConfig(raw) {
  const errors = [];
  const cfg = { ...DEFAULT_CONFIG, customForbiddenImports: [...DEFAULT_CONFIG.customForbiddenImports], ignorePaths: [] };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { cfg, errors: ['la config debe ser un objeto JSON'] };
  const h = raw.harness;
  if (h === undefined) return { cfg, errors: ['falta el bloque "harness"'] };
  if (h === null || typeof h !== 'object' || Array.isArray(h)) return { cfg, errors: ['"harness" debe ser un objeto'] };
  const known = new Set([...BOOL_FLAGS, 'customForbiddenImports', 'ignorePaths', 'gitSafeguards']);
  for (const k of Object.keys(h)) if (!known.has(k)) errors.push(`clave desconocida "harness.${k}"`);
  for (const k of BOOL_FLAGS) {
    if (k in h) { if (typeof h[k] === 'boolean') cfg[k] = h[k]; else errors.push(`"harness.${k}" debe ser true o false`); }
  }
  for (const k of ['customForbiddenImports', 'ignorePaths']) {
    if (k in h) {
      if (Array.isArray(h[k]) && h[k].every((x) => typeof x === 'string' && x.length > 0)) cfg[k] = [...h[k]];
      else errors.push(`"harness.${k}" debe ser una lista de textos no vacios`);
    }
  }
  return { cfg, errors };
}

/** Lee `<root>/.genaryth/project-harness-config.json`. Sin archivo: valores por defecto (comportamiento previo). */
export function loadProjectConfig(rootDir) {
  const file = path.join(rootDir, CONFIG_FILE);
  if (!fs.existsSync(file)) return { cfg: { ...DEFAULT_CONFIG }, errors: [], source: null };
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { return { cfg: { ...DEFAULT_CONFIG }, errors: [`JSON invalido: ${e.message}`], source: file }; }
  return { ...resolveConfig(raw), source: file };
}

/** Audita el contenido de UN archivo segun la config del proyecto. Devuelve las violaciones. */
export function auditContent(relPath, content, cfg = DEFAULT_CONFIG) {
  const out = [];
  {
    // A. Escaneo de secretos
    if (cfg.blockSecretLeaks) out.push(...scanSecrets(content, relPath));

    // B. Hexagonal Boundary (dominio puro no debe importar infraestructura)
    if (cfg.enforceHexagonalDomainPurity && (relPath.includes('/domain/') || relPath.includes('/entities/'))) {
      const badImports = cfg.customForbiddenImports;
      for (const imp of badImports) {
        if (content.includes(`from '${imp}`) || content.includes(`from "${imp}`)) {
          out.push({
            file: relPath,
            category: 'ARCHITECTURAL_BOUNDARY',
            rule: `HEXAGONAL_PURITY:${imp}`,
            message: `Módulo de dominio puro no debe importar infraestructura (${imp}).`
          });
        }
      }
    }

    // C. Anti-Any en DTOs y Contratos
    if (cfg.enforceNoAnyInDtos && (relPath.endsWith('.dto.ts') || relPath.endsWith('.contract.ts'))) {
      if (/(:\s*any\b|<any>|\bas\s+any\b)/.test(content)) {
        out.push({
          file: relPath,
          category: 'TYPE_SAFETY',
          rule: 'NO_ANY_IN_DTOS',
          message: `Uso no autorizado de tipo 'any' en contrato DTO.`
        });
      }
    }

    // D. React Server Component boundary check
    if (cfg.enforceRscBoundaries && (relPath.includes('/app/') && (relPath.endsWith('page.tsx') || relPath.endsWith('layout.tsx'))) && !USE_CLIENT.test(content)) {
      const clientHooks = ['useState', 'useEffect', 'useLayoutEffect', 'useReducer'];
      for (const hook of clientHooks) {
        if (new RegExp(`\\b${hook}\\s*\\(`).test(content)) {
          out.push({
            file: relPath,
            category: 'ARCHITECTURAL_BOUNDARY',
            rule: 'RSC_CLIENT_HOOK_LEAK',
            message: `Server Component invoca '${hook}'. Extrae a Client Island ('use client').`
          });
        }
      }
    }
  }
  return out;
}

function runAudit({ stagedOnly = false } = {}) {
  const rootDir = process.cwd();
  console.log('\x1b[1m\x1b[36m%s\x1b[0m', '🛡️  [GENARYTH LOCAL HARNESS] Verificando integridad de repositorio...');

  const { cfg, errors: cfgErrors, source } = loadProjectConfig(rootDir);
  if (cfgErrors.length > 0) {
    console.error('\x1b[1m\x1b[31m%s\x1b[0m', `❌ [CONFIG INVALIDA] ${path.relative(rootDir, source)}:`);
    for (const e of cfgErrors) console.error(`   • ${e}`);
    process.exit(2);
  }
  if (source) console.log(`   Config de proyecto: ${path.relative(rootDir, source)}`);
  if (!cfg.enabled) {
    console.log('   ⏸️  Harness deshabilitado por la config del proyecto (harness.enabled = false).');
    return true;
  }

  let filesToScan = [];
  if (stagedOnly) {
    const staged = getStagedFiles();
    if (staged.length === 0) {
      console.log('   ℹ️  No hay archivos en staging para auditar.');
      return true;
    }
    filesToScan = staged.map(f => path.join(rootDir, f)).filter(f => fs.existsSync(f));
    console.log(`   Auditoría de pre-commit sobre ${filesToScan.length} archivo(s) en staging.`);
  } else {
    filesToScan = getAllTrackedFiles(rootDir);
    console.log(`   Auditoría de workspace completa sobre ${filesToScan.length} archivo(s).`);
  }

  const violations = [];

  for (const filePath of filesToScan) {
    const relPath = path.relative(rootDir, filePath);
    if (cfg.ignorePaths.some((ig) => relPath === ig || relPath.startsWith(ig.replace(/\/?$/, '/')))) continue;
    // Ignorar lockfiles o minificados
    if (relPath.endsWith('pnpm-lock.yaml') || relPath.endsWith('package-lock.json')) continue;

    let content = '';
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch {
      continue;
    }

    violations.push(...auditContent(relPath, content, cfg));
  }

  if (violations.length > 0) {
    console.error('\n\x1b[1m\x1b[31m%s\x1b[0m', `❌ [LOCAL HARNESS VIOLATIONS]: Encontradas ${violations.length} violación(es) de guardrail:`);
    for (const v of violations) {
      console.error(`   • [${v.category}] ${v.file}: ${v.message} (\x1b[33m${v.rule}\x1b[0m)`);
    }
    console.error('\n\x1b[31m%s\x1b[0m', 'Corrige las infracciones anteriores para cumplir con la directiva ADR-011 de Genaryth.');
    return false;
  }

  console.log('\x1b[1m\x1b[32m%s\x1b[0m', '✅ [LOCAL HARNESS PASSED]: Cero fugas de secretos y límites arquitectónicos respetados.\n');
  return true;
}

// Solo se ejecuta como CLI; al importarlo (tests) expone scanSecrets sin auditar el cwd.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const isStagedOnly = process.argv.includes('--staged');
  const passed = runAudit({ stagedOnly: isStagedOnly });
  process.exit(passed ? 0 : 1);
}
