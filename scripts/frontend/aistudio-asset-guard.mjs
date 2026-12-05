#!/usr/bin/env node
/**
 * TaxGuard Master Recovery 16.0 — Phase 24 AI Studio Asset Guardrail
 *
 * Ensures non-runtime uploaded prompt pastes (e.g., `Paste_*`, `.txt`, `.md`, extensionless notes)
 * never contaminate `public/assets/aistudio/` or built `dist/assets/aistudio/` static output,
 * while verifying that legitimate Destria branding image assets remain intact.
 */

import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.ico', '.avif']);
const REQUIRED_BRANDING_ASSETS = [
  'DeStria_AI_Accounting_Emblem_579f8ed8.png',
  'Destria_Tax_Services_AI_Logo_810c0a9f.png',
];

function scanAssetDir(relDir) {
  const fullDir = path.join(root, relDir);
  if (!fs.existsSync(fullDir)) {
    return { exists: false, violations: [], files: [] };
  }
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  const violations = [];
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name === '.gitignore') continue;
    files.push(entry.name);
    const ext = path.extname(entry.name).toLowerCase();
    if (/^Paste_/i.test(entry.name) || !ALLOWED_EXTENSIONS.has(ext)) {
      violations.push(path.join(relDir, entry.name));
    }
  }
  return { exists: true, violations, files };
}

const publicScan = scanAssetDir('public/assets/aistudio');
const distScan = scanAssetDir('dist/assets/aistudio');

const missingRequired = REQUIRED_BRANDING_ASSETS.filter(
  (asset) => !publicScan.files.includes(asset)
);

const allViolations = [...publicScan.violations, ...distScan.violations];

if (allViolations.length > 0 || missingRequired.length > 0) {
  if (allViolations.length > 0) {
    console.error('[AI Studio Asset Guard] FAILED — Non-runtime prompt/paste artifacts detected:');
    for (const v of allViolations) console.error(`  - ${v}`);
  }
  if (missingRequired.length > 0) {
    console.error('[AI Studio Asset Guard] FAILED — Required Destria image assets missing:');
    for (const m of missingRequired) console.error(`  - public/assets/aistudio/${m}`);
  }
  process.exit(1);
}

console.log(
  `[AI Studio Asset Guard] PASS — ${publicScan.files.length} valid media assets in public/assets/aistudio (0 paste/prompt artifacts).`
);
