export function isLocalServerLoginBuild(): boolean {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env.MODE === 'development' || import.meta.env.DEV === true;
  }
  return false;
}
