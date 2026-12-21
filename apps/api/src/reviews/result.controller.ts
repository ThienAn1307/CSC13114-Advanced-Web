import { Controller, Get, Header, Inject, Param, Req, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/auth.module.js';
import { Problem } from '../common/problem.js';
import { isUuid } from '../common/request.js';
import type { SubmissionRequest } from '../common/request.js';
import { REVIEWS } from './reviews.controller.js';
import type { ReviewReader } from './reviews.controller.js';

@Controller('v1/labs')
@UseGuards(JwtGuard)
export class ResultController {
  constructor(@Inject(REVIEWS) private readonly reviews: ReviewReader) {}

  @Get(':labId/result')
  @Header('Cache-Control', 'private, no-store')
  async result(@Req() request: SubmissionRequest, @Param('labId') labId: string) {
    const student = request.user!;
    if (student.role !== 'student')
      throw new Problem('forbidden-role', 'Only students may read their own result.');
    const result = isUuid(labId) ? await this.reviews.result(student.id, labId) : null;
    if (!result) throw new Problem('lab-not-found', 'Lab not found.');
    return result;
  }
}
