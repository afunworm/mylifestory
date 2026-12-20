import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { DbService } from './db/db.service';
import { SettingsService } from './settings/settings.service';
import { CoverPhotosController, EmptyBookController, SettingsController } from './settings/settings.controller';
import { AuthService } from './auth/auth.service';
import { AuthGuard } from './auth/auth.guard';
import { AuthController, PeopleController } from './auth/auth.controller';
import { BookController } from './book/book.controller';
import { BookService } from './book/book.service';
import { CoversService } from './book/covers.service';
import { NotesController } from './book/notes.controller';
import { NotesService } from './book/notes.service';
import { ConnectController } from './mcp/connect.controller';
import { ConnectService } from './mcp/connect.service';
import { McpController } from './mcp/mcp.controller';
import { secretFile } from './common/util';

@Module({
  imports: [JwtModule.register({ secret: secretFile('jwt.secret', 'JWT_SECRET'), signOptions: { expiresIn: '30d' } })],
  controllers: [AuthController, PeopleController, SettingsController, CoverPhotosController, EmptyBookController, BookController, NotesController, ConnectController, McpController],
  providers: [DbService, SettingsService, AuthService, BookService, CoversService, NotesService, ConnectService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
