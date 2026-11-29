// services/drive/cdnLinks.ts — Send downloads through the Bunny CDN instead of straight from B2.
//
// Set up once (owner): a Bunny pull zone whose origin is the private B2 bucket with "S3
// authentication" on (Bunny signs its own requests to B2; B2 → Bunny egress is free), and Token
// Authentication on. Then set on the API:
//   DRIVE_CDN_HOST        pull-zone hostname, e.g. plajah-drive.b-cdn.net (or a custom domain)
//   DRIVE_CDN_TOKEN_KEY   the pull zone's Token Authentication key
// Without both, downloads keep using short-lived B2 signed links. Server only.
//
// Recipients get a link to the edge nearest them; Bunny pulls the file from B2 once and serves
// repeat downloads from cache. The file name comes from the Content-Disposition stored on the
// object at upload (`contentDisposition`), because a CDN link can't ask B2 to rename per request.

import { createHash } from 'node:crypto';

export interface CdnConfig { host: string; tokenKey: string }

export function cdnConfigFromEnv(env: Record<string, string | undefined> = process.env): CdnConfig | null {
  const host = (env.DRIVE_CDN_HOST || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const tokenKey = (env.DRIVE_CDN_TOKEN_KEY || '').trim();
  return host && tokenKey ? { host, tokenKey } : null;
}

const encPath = (key: string) => key.split('/').map(encodeURIComponent).join('/');

/**
 * Bunny "advanced" token (SHA-256): base64url(sha256(key + path + expires)).
 * The link stops working at `expiresAt`; the cache key ignores token/expires.
 */
export function signCdnUrl(cfg: CdnConfig, objectKey: string, expiresAt: number): string {
  const path = `/${encPath(objectKey)}`;
  const expires = Math.floor(expiresAt / 1000);
  const token = createHash('sha256').update(cfg.tokenKey + path + expires).digest('base64')
    .replace(/\n/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  return `https://${cfg.host}${path}?token=${token}&expires=${expires}`;
}

/**
 * Content-Disposition stored on the object so a CDN download keeps its real name.
 * ASCII fallback + RFC 5987 UTF-8 form; header-safe (browsers can set it on a PUT).
 */
export function contentDisposition(name: string): string {
  const clean = String(name || 'file').replace(/[\r\n"\\]/g, '_').slice(0, 200) || 'file';
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_');
  const utf8 = encodeURIComponent(clean).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
