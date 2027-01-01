import { findSecrets } from '../staging/scan-secrets.mjs';

/**
 * Every VITE_ setting is written into the website and can be read by anyone. So the build stops when one of them has the
 * name or the form of a secret. Only names are reported, never a value.
 */
const SECRET_NAME = /SECRET|PRIVATE|PASSWORD$|SERVICE_ROLE|TOKEN|CREDENTIAL|(?<!ANON|PUBLISHABLE)_KEY$/;
export function publicSettingsWithSecrets(env) {
  return Object.entries(env).filter(([name, value]) => name.startsWith('VITE_') && typeof value === 'string' && value.trim()
    && (SECRET_NAME.test(name) || findSecrets(value).length > 0)).map(([name]) => name).sort();
}
export function refusePublicSecrets(env) {
  const names = publicSettingsWithSecrets(env);
  if (names.length) throw new Error(`These settings would publish a secret in the website: ${names.join(', ')}. Remove the VITE_ prefix and use them on the server only.`);
}
