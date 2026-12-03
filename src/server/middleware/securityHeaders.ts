import type { Request, Response, NextFunction } from 'express';

/**
 * Security headers applied to all HTTP responses.
 * - Prevents MIME sniffing and referrer leakage.
 * - Enforces no-store caching on all /api/* responses to protect taxpayer data.
 * - Sets HSTS when running in production.
 * - Avoids wildcard CORS on authenticated endpoints.
 */
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }

  next();
}
