/** Writes .env.example from the settings registry. Names and explanations only, never a value. */
import fs from 'node:fs';
import { renderEnvExample } from '../src/server/config/environmentRegistry';

fs.writeFileSync(new URL('../.env.example', import.meta.url), renderEnvExample());
