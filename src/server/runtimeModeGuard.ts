/**
 * Runtime mode guard for the server entry point. Imported FIRST by server.ts so it runs before any other module
 * initializes.
 *
 * The compiled production artifact (build/server.cjs) is production only:
 *   * NODE_ENV unset            -> production (the hosted start command sets nothing),
 *   * NODE_ENV=production       -> production,
 *   * any other NODE_ENV value  -> refuse to start, before development initialization (seed passwords, local
 *                                  super-administrator bootstrap, Vite, development-only routers) can run.
 * `npm run build` marks the bundle as compiled, so a copy with another file name is production only as well.
 * The source entry point (`tsx server.ts`, `npm run dev`) keeps choosing its mode from NODE_ENV.
 * The error names the rule only; it never echoes the environment value.
 */
import { productionStartupIssues } from './config/productionStartupConfig';

export type RuntimeModeDecision =
  | { action: 'run'; mode: 'production' | 'development'; setProduction: boolean }
  | { action: 'refuse'; message: string };

export const RUNTIME_MODE_REFUSAL =
  '[startup] Refusing to start: the compiled production server (build/server.cjs) requires NODE_ENV=production or no NODE_ENV. ' +
  'Use `npm run dev` for local development.';

export function isCompiledProductionArtifact(filename: string | undefined): boolean {
  return typeof filename === 'string' && /(^|[\\/])server\.cjs$/.test(filename);
}

/** Set to true by the build (package.json); it does not exist when the source runs directly. */
declare const TAXGUARD_COMPILED: boolean | undefined;
const compiled = typeof TAXGUARD_COMPILED !== 'undefined' && TAXGUARD_COMPILED === true;

export function decideRuntimeMode(nodeEnv: string | undefined, filename: string | undefined, isCompiled = compiled): RuntimeModeDecision {
  if (isCompiled || isCompiledProductionArtifact(filename)) {
    if (nodeEnv === undefined || nodeEnv === '') return { action: 'run', mode: 'production', setProduction: true };
    if (nodeEnv === 'production') return { action: 'run', mode: 'production', setProduction: false };
    return { action: 'refuse', message: RUNTIME_MODE_REFUSAL };
  }
  return { action: 'run', mode: nodeEnv === 'production' ? 'production' : 'development', setProduction: false };
}

const decision = decideRuntimeMode(process.env.NODE_ENV, typeof __filename !== 'undefined' ? __filename : undefined);
if (decision.action === 'refuse') {
  console.error(decision.message);
  process.exit(1);
}
if (decision.setProduction) process.env.NODE_ENV = 'production';

// Reject accidental development or unsafe staging configuration before application dependencies initialize.
if (decision.mode === 'production') {
  const issues = productionStartupIssues(process.env);
  if (issues.length) {
    console.error('[startup] Refusing unsafe production configuration: ' + issues.join(', '));
    process.exit(1);
  }
}
