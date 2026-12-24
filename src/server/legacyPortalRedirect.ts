import type { RequestHandler } from 'express';

const PREFIX = '/ar-tax-portal';

/**
 * The present address of a former /ar-tax-portal address, or null when the path is not one. Always a path of this
 * site: "//host" and "/\host" are addresses of ANOTHER site to a browser, so leading slashes, backslashes and
 * control characters are reduced to one slash.
 */
export function legacyPortalTarget(path: string): string | null {
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  // eslint-disable-next-line no-control-regex
  return `/${path.slice(PREFIX.length).replace(/^[\\/\u0000-\u0020]+/, '')}`;
}

export const redirectLegacyPortal: RequestHandler = (req, res, next) => {
  const target = legacyPortalTarget(req.path);
  return target === null ? next() : res.redirect(301, target);
};
