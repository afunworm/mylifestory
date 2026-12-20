import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { NavigationError, provideRouter, withComponentInputBinding, withInMemoryScrolling, withNavigationErrorHandler } from '@angular/router';
import { THEME_KEY } from '../wormkit/angular';
import { routes } from './app.routes';

/**
 * After an update the old page's lazy chunks are gone (new file names), so a tab opened before it can't load the next page and would
 * stay blank. Load the new version instead: once per address, so a real failure can't loop.
 */
function staleChunk(e: NavigationError) {
  const msg = String((e.error as any)?.message ?? e.error ?? '');
  if (!/dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError|Loading chunk/i.test(msg)) return;
  const key = `cb-reload:${e.url}`;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* private mode */ }
  location.assign(e.url);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
      withNavigationErrorHandler(staleChunk)),
    { provide: THEME_KEY, useValue: 'cb-theme' },
  ],
};
