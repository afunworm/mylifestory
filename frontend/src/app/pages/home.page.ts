import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '../../wormkit/angular';
import { Auth } from '../core/auth';

/** The first page after signing in. Replace the empty state with the app's main view. */
@Component({
  selector: 'cb-home',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head"><h1>Home<div class="sub">Signed in as {{ auth.user()?.displayName }}</div></h1></div>
      <div class="card"><div class="empty">
        <div class="big"><wk-icon name="sparkles" [size]="28" /></div>
        <h3>Nothing here yet</h3>
        <p>A book that writes itself: a writing assistant fills the chapters over MCP, readers turn the pages as they appear. This is where the main view goes.</p>
      </div></div>
    </div>`,
})
export class HomePage {
  readonly auth = inject(Auth);
}
