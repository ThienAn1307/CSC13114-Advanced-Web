import { Controller, Get, Header, Inject } from '@nestjs/common';
import { API_CONFIG } from './config.js';
import type { ApiConfig } from './config.js';

/** docs/contract/get-version.md: which commit this API was started from. No token needed. */
@Controller('v1')
export class VersionController {
  // Nest builds the controller once, when the app starts, so this is the start time.
  private readonly startedAt = new Date().toISOString();

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  @Get('version')
  @Header('Cache-Control', 'no-store')
  version(): { commit: string; startedAt: string } {
    return { commit: this.config.commit ?? 'unknown', startedAt: this.startedAt };
  }
}
