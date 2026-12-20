import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, User } from './auth.service';
import { CurrentUser, Public } from './auth.guard';
import { SettingsService } from '../settings/settings.service';
import { VERSION } from '../common/version';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly settings: SettingsService) {}

  /** What the app needs before anything else: version, site name, whether setup is needed, who is signed in. */
  @Public() @Get('status')
  status(@Req() req: Request & { user?: User }) {
    const s = this.settings.get();
    return { version: VERSION, site: s.siteName, setup: this.auth.needsSetup(), signup: s.allowSignup, user: req.user ?? null };
  }

  @Public() @Post('setup')
  setup(@Body() b: { username?: string; password?: string }) { return this.auth.setup(b?.username, b?.password); }

  @Public() @Post('login')
  login(@Body() b: { username?: string; password?: string }) { return this.auth.login(b?.username, b?.password); }

  @Public() @Post('register')
  register(@Body() b: { username?: string; password?: string }) { return this.auth.register(b?.username, b?.password); }

  @Get('me')
  me(@CurrentUser() u: User) { return u; }

  /** Ends every session of this account (all devices). */
  @Post('logout-everywhere')
  logoutEverywhere(@CurrentUser() u: User) { this.auth.logoutEverywhere(u.id); return { ok: true }; }
}
