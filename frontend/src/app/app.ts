import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Host } from '../wormkit/angular';

/** The root: pages, plus <wk-host /> for toasts, confirm/prompt dialogs and the saved theme. The signed-in layout is Shell. */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Host],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet /><wk-host />`,
})
export class App {}
