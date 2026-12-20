import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser, Public, Roles } from '../auth/auth.guard';
import type { User } from '../auth/auth.service';
import { ipOf } from '../common/http';
import { Throttle } from '../common/throttle';
import { AuthorizeRequest, ConnectService } from './connect.service';

/** Keys and connected apps of the signed-in person, and the OAuth endpoints apps use to connect. */
@Controller()
@Roles('admin', 'editor')
export class ConnectController {
  private readonly registrations = new Throttle(30, 60 * 60_000);
  constructor(private readonly connect: ConnectService) {}

  @Get('connections') list(@CurrentUser() u: User) { return this.connect.list(u.id); }
  /** The key is only in this answer. */
  @Post('connections') create(@CurrentUser() u: User, @Body() b: { name?: string }) { return this.connect.createKey(u.id, b?.name); }
  @Delete('connections/:id') remove(@CurrentUser() u: User, @Param('id', ParseIntPipe) id: number) { this.connect.remove(u.id, id); return this.connect.list(u.id); }

  /** The consent screen (/authorize in the web app): what is asking, then the person's answer. */
  @Post('oauth/check') @HttpCode(200) check(@Body() q: AuthorizeRequest) { return this.connect.check(q); }
  @Post('oauth/decide') @HttpCode(200) decide(@CurrentUser() u: User, @Body() b: { request: AuthorizeRequest; allow?: boolean }) { return this.connect.decide(u.id, b?.request, b?.allow === true); }

  @Public() @Post('oauth/register') register(@Body() b: Record<string, unknown>, @Req() req: Request) {
    this.registrations.check(ipOf(req)); this.registrations.hit(ipOf(req));
    return this.connect.register(b);
  }
  @Public() @Post('oauth/token') @HttpCode(200) @Header('Cache-Control', 'no-store') token(@Body() b: Record<string, unknown>) { return this.connect.token(b); }
}
