import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Host, Theme } from '../wormkit/angular';
import { Auth } from './core/auth';

/** The root: pages, plus <wk-host /> for toasts, confirm/prompt dialogs and the saved theme. The signed-in layout is Shell. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Host],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet /><wk-host />`,
})
export class App {
  constructor() {
    const auth = inject(Auth), theme = inject(Theme);
    // The kit's theme follows what each person picked; with dark mode off there is nothing to pick.
    effect(() => { if (!auth.darkMode() && theme.pref() !== 'light') theme.pref.set('light'); });
  }
}
