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

function runAudit({ stagedOnly = false } = {}) {
  const rootDir = process.cwd();
  console.log('\x1b[1m\x1b[36m%s\x1b[0m', '🛡️  [GENARYTH LOCAL HARNESS] Verificando integridad de repositorio...');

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
    // Ignorar lockfiles o minificados
    if (relPath.endsWith('pnpm-lock.yaml') || relPath.endsWith('package-lock.json')) continue;

    let content = '';
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch {
      continue;
    }

    // A. Escaneo de secretos
    violations.push(...scanSecrets(content, relPath));

    // B. Hexagonal Boundary (dominio puro no debe importar infraestructura)
    if (relPath.includes('/domain/') || relPath.includes('/entities/')) {
      const badImports = ['@nestjs/', '@prisma/client', 'typeorm', 'express', 'fastify'];
      for (const imp of badImports) {
        if (content.includes(`from '${imp}`) || content.includes(`from "${imp}`)) {
          violations.push({
            file: relPath,
            category: 'ARCHITECTURAL_BOUNDARY',
            rule: `HEXAGONAL_PURITY:${imp}`,
            message: `Módulo de dominio puro no debe importar infraestructura (${imp}).`
          });
        }
      }
    }

    // C. Anti-Any en DTOs y Contratos
    if (relPath.endsWith('.dto.ts') || relPath.endsWith('.contract.ts')) {
      if (/(:\s*any\b|<any>|\bas\s+any\b)/.test(content)) {
        violations.push({
          file: relPath,
          category: 'TYPE_SAFETY',
          rule: 'NO_ANY_IN_DTOS',
          message: `Uso no autorizado de tipo 'any' en contrato DTO.`
        });
      }
    }

    // D. React Server Component boundary check
    if ((relPath.includes('/app/') && (relPath.endsWith('page.tsx') || relPath.endsWith('layout.tsx'))) && !USE_CLIENT.test(content)) {
      const clientHooks = ['useState', 'useEffect', 'useLayoutEffect', 'useReducer'];
      for (const hook of clientHooks) {
        if (new RegExp(`\\b${hook}\\s*\\(`).test(content)) {
          violations.push({
            file: relPath,
            category: 'ARCHITECTURAL_BOUNDARY',
            rule: 'RSC_CLIENT_HOOK_LEAK',
            message: `Server Component invoca '${hook}'. Extrae a Client Island ('use client').`
          });
        }
      }
    }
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
