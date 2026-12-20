import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Dialogs, Icon, Toasts, copy } from '../../wormkit/angular';
import { Api, Connection } from '../core/api';

/** Connect the writing assistant: by address (it signs in here), or with a key. */
@Component({
  selector: 'cb-connect',
  imports: [DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page narrow">
      <div class="page-head"><h1>Connect<div class="sub">Let Claude, or another assistant that speaks MCP, write the book. What it saves shows on the pages at once.</div></h1></div>
      <div class="card">
        <h2>In the Claude app</h2><div class="sub">Settings, Connectors, Add custom connector. Paste this address; then sign in here and allow it. The site has to be reachable from the internet over https.</div>
        <div class="code">{{ url }}<button class="ghost icon sm copy" (click)="copy(url)" aria-label="Copy"><wk-icon name="copy" [size]="15" /></button></div>
      </div>
      <div class="card">
        <h2>In Claude Code</h2><div class="sub">Run this, then /mcp to sign in. Or make a key to connect without a browser.</div>
        <div class="code">{{ command }}<button class="ghost icon sm copy" (click)="copy(command)" aria-label="Copy"><wk-icon name="copy" [size]="15" /></button></div>
        @if (key()) {
          <div class="alert ok mt">Copy this now: the key isn't shown again.</div>
          <div class="code mt">{{ command }} --header "Authorization: Bearer {{ key() }}"<button class="ghost icon sm copy" (click)="copy(command + ' --header &quot;Authorization: Bearer ' + key() + '&quot;')" aria-label="Copy"><wk-icon name="copy" [size]="15" /></button></div>
        } @else { <button class="mt" (click)="create()"><wk-icon name="key" [size]="15" /> Make a key</button> }
      </div>
      <div class="card">
        <h2>Connected</h2><div class="sub">Apps and keys that can write as you.</div>
        @if (list(); as l) {
          @if (l.length) {
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Last used</th><th></th></tr></thead><tbody>
              @for (c of l; track c.id) { <tr><td>{{ c.name }} <span class="chip">{{ c.app ? 'app' : 'key' }}</span></td><td>{{ c.lastUsedAt ? (c.lastUsedAt | date: 'medium') : 'Never' }}</td><td><button class="ghost sm" (click)="remove(c)">Disconnect</button></td></tr> }
            </tbody></table></div>
          } @else { <div class="empty"><div class="big"><wk-icon name="plug" [size]="26" /></div><h3>Nothing connected yet</h3><p>Connect Claude, then ask it: "Plan a book about… and write the first chapter."</p></div> }
        } @else { <span class="spinner"></span> }
      </div>
    </div>`,
  styles: [`.mt { margin-top: 12px; }`],
})
export class ConnectPage {
  private api = inject(Api);
  private toasts = inject(Toasts);
  private dialogs = inject(Dialogs);
  readonly url = `${location.origin}/api/mcp`;
  readonly command = `claude mcp add --transport http book ${this.url}`;
  readonly key = signal('');
  readonly list = signal<Connection[] | null>(null);

  constructor() { void this.load(); }
  private async load() { try { this.list.set(await this.api.connections()); } catch (e) { this.toasts.bad(e); } }
  copy(text: string) { void copy(text, this.toasts); }

  async create() {
    const name = await this.dialogs.prompt('Make a key', 'Name', '', { ok: 'Make the key', placeholder: 'Claude Code on my laptop' });
    if (name === null) return;
    try { this.key.set((await this.api.createKey(name)).key); await this.load(); } catch (e) { this.toasts.bad(e); }
  }
  async remove(c: Connection) {
    if (!await this.dialogs.confirm(`Disconnect ${c.name}?`, 'It can no longer read or write the book.', { ok: 'Disconnect', danger: true })) return;
    try { this.list.set(await this.api.removeConnection(c.id)); this.toasts.ok('Disconnected'); } catch (e) { this.toasts.bad(e); }
  }
}
