export function apiEndpoint(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string' &&
    import.meta.env.VITE_API_BASE_URL.trim().length > 0
      ? import.meta.env.VITE_API_BASE_URL.trim().replace(/\/$/, '')
      : '';
  return base ? `${base}${normalized}` : normalized;
}
