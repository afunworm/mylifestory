import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { AppModule } from './app.module';
import { SettingsService } from './settings/settings.service';
import { baseUrl } from './common/http';
import { VERSION } from './common/version';
import { docsPage } from './docs/docs';
import { openapi } from './docs/openapi';

/** The built Angular app. Docker: STATIC_DIR=/app/public. Local: frontend/dist/frontend/browser. */
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || path.join(__dirname, '..', '..', 'frontend', 'dist', 'frontend', 'browser'));
/** The public API reference: one Markdown file, rendered on the server at /docs and served raw at /docs/api.md and /llms.txt. */
const DOCS_SRC = path.resolve(__dirname, '..', '..', 'frontend', 'public', 'docs', 'api.md');
const DOCS_FILE = fs.existsSync(DOCS_SRC) ? DOCS_SRC : path.join(STATIC_DIR, 'docs', 'api.md');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  // which reverse proxies to believe for X-Forwarded-* (client IP, https): "true", a hop count ("2"), or addresses/subnets
  const tp = (process.env.TRUST_PROXY ?? '').trim() || 'loopback, linklocal, uniquelocal';
  app.set('trust proxy', tp === 'true' ? true : tp === 'false' ? false : /^\d+$/.test(tp) ? Number(tp) : tp);
  app.disable('x-powered-by');
  // Only these take big bodies: the MCP server (whole chapters, cover pictures), photos for covers, and notes with their photos.
  app.use('/api/admin/cover-photos', express.raw({ type: 'image/*', limit: '12mb' }));
  app.use('/api/mcp', express.json({ limit: '12mb' }));
  app.use('/api/notes', express.json({ limit: '14mb' }));
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '100kb' });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();

  const settings = app.get(SettingsService);
  const site = () => settings.get().siteName || 'My Life Story';
  const base = (req: express.Request) => baseUrl(req, settings.get().siteUrl);

  /* ---------- public API reference ---------- */
  const docsMd = (req: express.Request) => fs.readFileSync(DOCS_FILE, 'utf8')
    .replaceAll('{{BASE}}', base(req)).replaceAll('{{SITE}}', site()).replaceAll('{{VERSION}}', VERSION);
  const markdown = (req: express.Request, res: express.Response) => {
    if (!fs.existsSync(DOCS_FILE)) return res.status(404).type('text/plain').send('No API reference in this build');
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('text/markdown; charset=utf-8').send(docsMd(req));
  };
  app.use('/docs/api.md', markdown);
  app.use('/llms.txt', markdown);
  // The docs page borrows the app's own stylesheet, so it has the same wormkit look and brand.
  const appCss = () => { try { const f = fs.readdirSync(STATIC_DIR).find(n => /^styles(-[A-Z0-9]+)?\.css$/i.test(n)); return f ? `/${f}` : ''; } catch { return ''; } };
  app.use('/docs', (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.method !== 'GET' || req.path !== '/' || !fs.existsSync(DOCS_FILE)) return next();
    res.setHeader('Cache-Control', 'no-cache'); res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.type('html').send(docsPage({ md: docsMd(req), base: base(req), site: site(), version: VERSION, css: appCss(), dark: settings.get().darkMode }));
  });
  app.use('/api/openapi.json', (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(openapi(base(req), site(), VERSION));
  });

  /* ---------- how an assistant finds out where to sign in (RFC 9728, RFC 8414) ---------- */
  const wellKnown = (make: (b: string) => unknown) => (req: express.Request, res: express.Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'no-cache');
    res.json(make(base(req)));
  };
  app.use('/.well-known/oauth-protected-resource', wellKnown(b => ({ resource: `${b}/api/mcp`, authorization_servers: [b], bearer_methods_supported: ['header'] })));
  app.use('/.well-known/oauth-authorization-server', wellKnown(b => ({
    issuer: b, authorization_endpoint: `${b}/authorize`, token_endpoint: `${b}/api/oauth/token`, registration_endpoint: `${b}/api/oauth/register`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
  })));

  /* ---------- the web app ---------- */
  const index = path.join(STATIC_DIR, 'index.html');
  if (fs.existsSync(index)) {
    app.use(express.static(STATIC_DIR, { index: false, redirect: false, maxAge: '1h', setHeaders: (res, f) => {
      if (f.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    } }));
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      if (/\.(js|mjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|json|txt|md|webmanifest)$/i.test(req.path)) return res.status(404).type('text/plain').send('Not found');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Referrer-Policy', 'same-origin');
      if (settings.get().darkMode) return res.sendFile(index);
      // Light from the first paint, before the app has loaded (the script in index.html leaves a light-only page alone).
      res.type('html').send(fs.readFileSync(index, 'utf8').replace('<html ', '<html data-theme="light" data-light-only '));
    });
  } else Logger.warn(`No frontend build at ${STATIC_DIR} (API only; run "ng serve" in frontend/)`, 'Static');

  const port = Number(process.env.PORT || 3700);
  await app.listen(port, '0.0.0.0');
  Logger.log(`My Life Story ${VERSION} on http://localhost:${port}`, 'Main');
}
bootstrap();
