import type { Request } from 'express';

/** The site's own address: Admin ▸ Settings "Site URL", else what the request (and a reverse proxy) says. */
export function baseUrl(req: Request, siteUrl: string): string {
  if (siteUrl) return siteUrl.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}
export const ipOf = (req: Request) => String(req.ip || req.socket?.remoteAddress || '');
