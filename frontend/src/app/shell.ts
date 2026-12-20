import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon, Theme } from '../wormkit/angular';
import { Auth } from './core/auth';

/** The signed-in layout: a sidebar with the app's pages, and the page on the right. Add a page's link to `nav`. */
@Component({
  selector: 'cb-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside [class.open]="menu()">
      <a class="brand" routerLink="/" (click)="menu.set(false)"><span class="mark">{{ initial() }}</span>{{ auth.status()?.site }}</a>
      <nav>
        @for (n of nav(); track n.path) {
          <a [routerLink]="n.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: n.path === '/' }" (click)="menu.set(false)"><wk-icon [name]="n.icon" [size]="17" /> {{ n.label }}</a>
        }
        @if (auth.isAdmin()) {
          <div class="h">Admin</div>
          <a routerLink="/people" routerLinkActive="active" (click)="menu.set(false)"><wk-icon name="users" [size]="17" /> People</a>
          <a routerLink="/admin/settings" routerLinkActive="active" (click)="menu.set(false)"><wk-icon name="settings" [size]="17" /> Settings</a>
        }
      </nav>
      <div class="muted small ver">v{{ auth.status()?.version }}</div>
      <div class="foot">
        <a class="me" routerLink="/account" routerLinkActive="active" (click)="menu.set(false)"><span class="avatar sm">{{ (auth.user()?.displayName ?? '?')[0] }}</span><span class="ellipsis">{{ auth.user()?.displayName }}</span></a>
        @if (auth.darkMode()) { <button class="ghost icon sm" (click)="theme.cycle()" [attr.aria-label]="'Theme: ' + theme.pref()" [title]="'Theme: ' + theme.pref()"><wk-icon [name]="themeIcon()" [size]="16" /></button> }
        <button class="ghost icon sm" (click)="signOut()" aria-label="Sign out" title="Sign out"><wk-icon name="logout" [size]="16" /></button>
      </div>
    </aside>
    <button class="ghost icon burger" (click)="menu.set(!menu())" aria-label="Menu"><wk-icon name="menu" /></button>
    <main><router-outlet /></main>`,
  styles: [`
    :host { display: grid; grid-template-columns: var(--side) minmax(0, 1fr); min-height: 100vh; }
    aside { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 6px; padding: 16px 12px; background: var(--bg2); border-right: 1px solid var(--line); }
    .brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 14px; font-weight: 750; font-size: 16px; color: var(--ink); letter-spacing: -.02em; }
    .brand:hover { text-decoration: none; }
    .mark { width: 30px; height: 30px; border-radius: 9px; background: var(--grad); color: var(--accent-ink); display: grid; place-items: center; font-weight: 800; }
    nav { display: flex; flex-direction: column; gap: 2px; flex: 1; overflow: auto; }
    nav a { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 9px; color: var(--ink2); font-weight: 550; font-size: 13.5px; }
    nav a:hover { background: var(--surface2); color: var(--ink); text-decoration: none; }
    nav a.active { background: var(--accent-soft); color: var(--accent); }
    nav .h { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: var(--muted); padding: 16px 10px 6px; }
    .ver { padding: 0 10px; }
    .foot { display: flex; align-items: center; gap: 4px; padding-top: 10px; border-top: 1px solid var(--line); }
    .me { display: flex; align-items: center; gap: 9px; flex: 1; min-width: 0; padding: 6px 8px; border-radius: 9px; color: var(--ink); font-weight: 550; font-size: 13.5px; }
    .me:hover, .me.active { background: var(--surface2); text-decoration: none; }
    .burger { display: none; }
    @media (max-width: 900px) {
      :host { grid-template-columns: 1fr; }
      aside { position: fixed; z-index: 100; inset: 0 auto 0 0; width: min(var(--side), 85vw); transform: translateX(-100%); transition: transform .2s; box-shadow: var(--shadow-lg); }
      aside.open { transform: none; }
      main { padding-top: 44px; } /* keeps the page's own buttons clear of the menu button */
      .burger { display: inline-flex; position: fixed; top: 10px; right: 10px; z-index: 90; background: var(--glass); backdrop-filter: blur(12px); }
    }
  `],
})
export class Shell {
  readonly auth = inject(Auth);
  readonly theme = inject(Theme);
  private router = inject(Router);
  readonly menu = signal(false);
  /** The app's pages in the sidebar. */
  readonly nav = computed(() => [
    { path: '/', label: 'Read the book', icon: 'book' },
    ...(this.auth.canWrite() ? [{ path: '/notes', label: 'Notes', icon: 'note' }, { path: '/connect', label: 'Connect', icon: 'plug' }] : []),
  ]);
  readonly initial = computed(() => (this.auth.status()?.site ?? '?').slice(0, 1).toUpperCase());
  readonly themeIcon = computed(() => ({ system: 'monitor', dark: 'moon', light: 'sun' })[this.theme.pref()]);
  async signOut() { await this.auth.signOut(); this.router.navigateByUrl('/login'); }
}
