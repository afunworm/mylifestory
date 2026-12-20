import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.guard';
import type { User } from '../auth/auth.service';
import { NotesService } from './notes.service';

/** Text and photos for the assistant to write from. */
@Controller('notes')
@Roles('admin', 'editor')
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  @Get() list() { return this.notes.list().map(n => ({ ...n, photos: n.photos.map(p => ({ ...p, image: `/api/book/images/${p.image}` })) })); }
  @Post() add(@CurrentUser() u: User, @Body() b: { text?: string; photos?: { data: string; caption?: string }[] }) { this.notes.add(u.id, b); return this.list(); }
  @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() b: { text?: string; used?: boolean }) { this.notes.update(id, b); return this.list(); }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { this.notes.remove(id); return this.list(); }
}
