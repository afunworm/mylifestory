import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, User } from './auth.service';
import { CurrentUser, Public, Roles } from './auth.guard';
import { SettingsService } from '../settings/settings.service';
import { VERSION } from '../common/version';
import { baseUrl, ipOf } from '../common/http';
import { Throttle } from '../common/throttle';

@Controller('auth')
export class AuthController {
  private readonly tries = new Throttle(10, 10 * 60_000);
  constructor(private readonly auth: AuthService, private readonly settings: SettingsService) {}

  /** What the app needs before anything else: version, site name, whether setup is needed, who is signed in. */
  @Public() @Get('status')
  status(@Req() req: Request & { user?: User }) {
    const s = this.settings.get();
    return { version: VERSION, site: s.siteName, setup: this.auth.needsSetup(), bookAccess: s.bookAccess, darkMode: s.darkMode, user: req.user ?? null };
  }

  @Public() @Post('setup')
  setup(@Body() b: { username?: string; password?: string }) { return this.auth.setup(b?.username, b?.password); }

  @Public() @Post('login')
  login(@Body() b: { username?: string; password?: string }, @Req() req: Request) {
    return this.tries.guard(ipOf(req), () => this.auth.login(b?.username, b?.password));
  }

  /** What an invite link is for. The token comes in the body, so it stays out of access logs. */
  @Public() @Post('invite')
  invite(@Body() b: { token?: string }, @Req() req: Request) { return this.tries.guard(ipOf(req), () => ({ role: this.auth.checkInvite(b?.token).role })); }

  @Public() @Post('join')
  join(@Body() b: { token?: string; username?: string; password?: string }) { return this.auth.join(b?.token, b?.username, b?.password); }

  @Get('me')
  me(@CurrentUser() u: User) { return u; }

  /** Ends every session of this account (all devices). */
  @Post('logout-everywhere')
  logoutEverywhere(@CurrentUser() u: User) { this.auth.logoutEverywhere(u.id); return { ok: true }; }
}

/** Who has an account, and the invites that are still open (admins). */
@Controller('people')
@Roles('admin')
export class PeopleController {
  constructor(private readonly auth: AuthService, private readonly settings: SettingsService) {}

  @Get() list() { return { people: this.auth.people(), invites: this.auth.invites() }; }
  @Patch(':id') update(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number, @Body() b: { role?: string; disabled?: boolean }) {
    this.auth.updatePerson(me, id, b ?? {}); return this.list();
  }
  @Delete(':id') remove(@CurrentUser() me: User, @Param('id', ParseIntPipe) id: number) { this.auth.removePerson(me, id); return this.list(); }

  /** The link is only in this answer. */
  @Post('invites') invite(@Body() b: { role?: string; note?: string }, @Req() req: Request) {
    const { token, ...inv } = this.auth.invite(b?.role, b?.note);
    return { ...inv, link: joinLink(baseUrl(req, this.settings.get().siteUrl), token) };
  }
  @Delete('invites/:id') removeInvite(@Param('id', ParseIntPipe) id: number) { this.auth.removeInvite(id); return this.list(); }
}

/** The token sits after the #, which browsers never send to a server. */
export const joinLink = (base: string, token: string) => `${base}/join#${token}`;
