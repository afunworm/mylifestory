import { Body, Controller, Get, Put } from '@nestjs/common';
import { Roles } from '../auth/auth.guard';
import { SettingsService } from './settings.service';

@Controller('admin/settings')
@Roles('admin')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get() get() { return this.settings.forBrowser(); }
  @Put() put(@Body() body: Record<string, unknown>) { return this.settings.update(body ?? {}); }
}
