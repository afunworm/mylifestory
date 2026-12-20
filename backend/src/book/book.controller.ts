import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import path from 'node:path';
import { Public } from '../auth/auth.guard';
import type { User } from '../auth/auth.service';
import { ipOf } from '../common/http';
import { Throttle } from '../common/throttle';
import { sameSecret } from '../common/util';
import { SettingsService } from '../settings/settings.service';
import { BookService, Cover } from './book.service';
import { IMAGES_DIR, IMAGE_TYPES } from './covers.service';

type Req_ = Request & { user?: User };

/** What readers see. Open to people with an account, and, depending on the setting, to holders of the book's password or everyone. */
@Controller('book')
@Public()
export class BookController {
  private readonly tries = new Throttle(10, 10 * 60_000);
  constructor(private readonly book: BookService, private readonly settings: SettingsService, private readonly jwt: JwtService) {}

  /** The book's password for a reader token (header x-reader), good for 30 days or until the password changes. */
  @Post('unlock')
  unlock(@Body() b: { password?: string }, @Req() req: Request) {
    const s = this.settings.get();
    if (s.bookAccess !== 'password') throw new ForbiddenException('This book has no password');
    return this.tries.guard(ipOf(req), () => {
      if (!sameSecret(String(b?.password ?? ''), s.bookPassword)) throw new UnauthorizedException("That's not the password");
      return { reader: this.jwt.sign({ reader: this.settings.bookPasswordTag() }) };
    });
  }

  /** The details and the table of contents, without the summaries: those are the writer's plan, and give the story away. Each chapter has a `rev`; fetch its text again when that changes. */
  @Get()
  get(@Req() req: Req_) {
    this.allow(req);
    const { coverStyle, ...o } = this.book.outline();
    const cover = (c: Cover) => ({ image: c.image ? `/api/book/images/${c.image}` : '', state: c.state });
    return { ...o, cover: cover(o.cover), chapters: o.chapters.map(({ summary, ...c }) => ({ ...c, cover: cover(c.cover) })) };
  }

  @Get('chapters/:id')
  chapter(@Req() req: Req_, @Param('id', ParseIntPipe) id: number) { this.allow(req); return this.book.html(id); }

  /** Server-sent events: the revision now, and again after every change. */
  @Get('events')
  events(@Req() req: Req_, @Res() res: Response) {
    this.allow(req);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const send = (rev: number) => res.write(`data: ${JSON.stringify({ rev })}\n\n`);
    send(this.book.book().rev);
    this.book.events.on('change', send);
    // Keeps proxies from closing a quiet connection.
    const beat = setInterval(() => res.write(': still here\n\n'), 25_000);
    req.on('close', () => { clearInterval(beat); this.book.events.off('change', send); });
  }

  /** Covers are loaded by <img>, which can't send a token: the random file name, only listed to people who may read, is the key. */
  @Get('images/:name')
  image(@Param('name') name: string, @Res() res: Response) {
    const ext = /^[0-9a-f]{32}\.(png|jpg|webp|svg)$/.exec(name)?.[1];
    if (!ext) return res.status(404).json({ statusCode: 404, message: 'No such picture' });
    // An SVG opened on its own must not run scripts or load anything.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(IMAGES_DIR, name), { headers: { 'Content-Type': IMAGE_TYPES[ext] }, maxAge: '365d', immutable: true, cacheControl: true }, e => {
      if (e && !res.headersSent) res.removeHeader('Cache-Control'), res.status(404).json({ statusCode: 404, message: 'No such picture' });
    });
  }

  private allow(req: Req_) {
    const { bookAccess } = this.settings.get();
    if (req.user || bookAccess === 'public') return;
    if (bookAccess === 'password') {
      try {
        const t = this.jwt.verify<{ reader?: string }>(String(req.headers['x-reader'] ?? ''));
        if (t.reader && sameSecret(t.reader, this.settings.bookPasswordTag())) return;
      } catch { /* none, expired, or not ours */ }
      throw new UnauthorizedException('This book needs its password');
    }
    throw new UnauthorizedException('Sign in to read this book');
  }
}
