import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { NavigationError, provideRouter, withComponentInputBinding, withInMemoryScrolling, withNavigationErrorHandler } from '@angular/router';
import { THEME_KEY, registerIcons } from '../wormkit/angular';
import { routes } from './app.routes';

registerIcons({
  minimize: ['M8 3v3a2 2 0 0 1-2 2H3', 'M21 8h-3a2 2 0 0 1-2-2V3', 'M3 16h3a2 2 0 0 1 2 2v3', 'M16 21v-3a2 2 0 0 1 2-2h3'],
  'chevrons-left': ['m11 17-5-5 5-5', 'm18 17-5-5 5-5'],
  'chevrons-right': ['m6 17 5-5-5-5', 'm13 17 5-5-5-5'],
});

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
