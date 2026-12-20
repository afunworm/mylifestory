import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Roles } from '../auth/auth.guard';
import { CoversService } from '../book/covers.service';
import { SettingsService } from './settings.service';

@Controller('admin/settings')
@Roles('admin')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get() get() { return this.settings.forBrowser(); }
  @Put() put(@Body() body: Record<string, unknown>) { return this.settings.update(body ?? {}); }
}

/** Reference photos for covers. The body of a POST is the photo itself (see main.ts). */
@Controller('admin/cover-photos')
@Roles('admin')
export class CoverPhotosController {
  constructor(private readonly covers: CoversService) {}

  @Get() list() {
    const of = (kind: 'book' | 'chapter') => this.covers.photos(kind).map(p => ({ id: p.id, image: `/api/book/images/${p.image}` }));
    return { book: of('book'), chapter: of('chapter') };
  }
  @Post(':kind') add(@Param('kind') kind: string, @Body() photo: unknown) { this.covers.addPhoto(kind, photo); return this.list(); }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { this.covers.removePhoto(id); return this.list(); }
}
