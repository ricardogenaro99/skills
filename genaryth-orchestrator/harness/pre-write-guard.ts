/**
 * Genaryth Autonomous Squad Framework (GASF v2.0)
 * Pre-Write & Runtime Guardrails Engine
 *
 * Intercepta y valida mutaciones de código en vuelo antes de que toquen el disco,
 * previniendo fugas de secretos, violaciones de Clean Architecture y anti-patrones.
 */

export interface GuardViolation {
  category: 'SECRET_LEAK' | 'ARCHITECTURAL_BOUNDARY' | 'TYPE_SAFETY' | 'COMMAND_SAFETY';
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  message: string;
  matchedRule: string;
  location?: string;
}

export interface GuardScanResult {
  passed: boolean;
  violations: GuardViolation[];
}

export interface CommandSafetyResult {
  allowed: boolean;
  reason?: string;
  matchedPattern?: string;
}

// Reglas cargadas desde la fuente unica (interceptor-rules.json) via rules-loader.mjs (M-02).
// No definir patrones aqui: editar el JSON.
// @ts-ignore: modulo JS sin tipos
import { loadRules, findSecret, matchForbiddenCommand } from './rules-loader.mjs';

const RULES = loadRules();

export const SECRET_PATTERNS: Array<{ name: string; pattern: RegExp; severity: 'CRITICAL' | 'HIGH'; placeholders: RegExp[] }> = RULES.secrets;

export const FORBIDDEN_COMMANDS: Array<{ pattern: RegExp; reason: string; errorCode: string }> = RULES.commands;

/**
 * Escanea el contenido de un archivo en busca de credenciales, tokens o secretos hardcodeados.
 */
export function scanContentForSecrets(content: string, filePath?: string): GuardViolation[] {
  const violations: GuardViolation[] = [];

  for (const rule of RULES.secrets) {
    const { name, severity } = rule;
    if (findSecret(rule, content)) {
      violations.push({
        category: 'SECRET_LEAK',
        severity,
        message: `Detectado potencial secreto hardcodeado (${name}). Los secretos deben inyectarse exclusivamente vía AWS Secrets Manager o variables de entorno.`,
        matchedRule: name,
        location: filePath
      });
    }
  }

  return violations;
}

/**
 * Valida límites arquitectónicos y directivas de diseño limpio (Hexagonal Architecture / RSC).
 */
export function validateArchitecturalBoundaries(filePath: string, content: string): GuardViolation[] {
  const violations: GuardViolation[] = [];

  // Regla 1: Dominio Hexagonal Puro (Domain Isolation)
  // La capa de dominio o entidades jamás debe importar frameworks de infraestructura (NestJS, Prisma, Express, Fastify)
  if (filePath.includes('/domain/') || filePath.includes('/entities/')) {
    const forbiddenImports = ['@nestjs/', '@prisma/client', 'typeorm', 'express', 'fastify'];
    for (const imp of forbiddenImports) {
      if (content.includes(`from '${imp}`) || content.includes(`from "${imp}`)) {
        violations.push({
          category: 'ARCHITECTURAL_BOUNDARY',
          severity: 'HIGH',
          message: `Violación de Arquitectura Hexagonal: El módulo de dominio puro (${filePath}) no debe tener dependencias de infraestructura acopladas (${imp}).`,
          matchedRule: `HEXAGONAL_DOMAIN_PURITY:${imp}`,
          location: filePath
        });
      }
    }
  }

  // Regla 2: Purity en DTOs y Contratos de Datos
  // Prohibido el uso de tipos 'any' o esquemas laxos en DTOs compartidos
  if (filePath.endsWith('.dto.ts') || filePath.endsWith('.contract.ts') || filePath.includes('/types/')) {
    if (/(:\s*any\b|<any>|\bas\s+any\b)/.test(content)) {
      violations.push({
        category: 'TYPE_SAFETY',
        severity: 'MEDIUM',
        message: `Uso no autorizado del tipo comodín 'any' en contrato DTO (${filePath}). En Genaryth todo payload debe estar fuertemente tipado con interfaces, Zod o class-validator.`,
        matchedRule: 'NO_ANY_IN_DTOS',
        location: filePath
      });
    }
  }

  // Regla 3: Server Component Boundary en Next.js
  // Si un archivo de página o layout de Next.js App Router usa hooks de cliente sin la directiva 'use client'
  if ((filePath.includes('/app/') && (filePath.endsWith('page.tsx') || filePath.endsWith('layout.tsx'))) && !content.includes("'use client'")) {
    const clientHooks = ['useState', 'useEffect', 'useLayoutEffect', 'useReducer'];
    for (const hook of clientHooks) {
      if (new RegExp(`\\b${hook}\\s*\\(`).test(content)) {
        violations.push({
          category: 'ARCHITECTURAL_BOUNDARY',
          severity: 'HIGH',
          message: `El Server Component (${filePath}) invoca el hook interactivo '${hook}'. Para cumplir el Genaryth Performance SLA, extrae este comportamiento a un Client Island aislado con 'use client'.`,
          matchedRule: 'RSC_CLIENT_HOOK_LEAK',
          location: filePath
        });
      }
    }
  }

  return violations;
}

/**
 * Intercepta un comando de terminal antes de su ejecución para comprobar si cumple las políticas de seguridad.
 */
export function validateCommandSafety(command: string): CommandSafetyResult {
  const hit = matchForbiddenCommand(RULES, command);
  if (hit) {
    return { allowed: false, reason: hit.reason, matchedPattern: hit.pattern.toString() };
  }

  return { allowed: true };
}

/**
 * Escaneo integral de pre-escritura combinando secretos, límites de arquitectura y tipado.
 */
export function preWriteAudit(filePath: string, content: string): GuardScanResult {
  const secretViolations = scanContentForSecrets(content, filePath);
  const archViolations = validateArchitecturalBoundaries(filePath, content);
  const allViolations = [...secretViolations, ...archViolations];

  return {
    passed: allViolations.length === 0,
    violations: allViolations
  };
}
