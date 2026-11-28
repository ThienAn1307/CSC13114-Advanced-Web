import { Controller, Get, Inject, Param, Req, UseGuards } from '@nestjs/common';
import { JwtGuard, StudentGuard } from '../auth/auth.module.js';
import { Problem } from '../common/problem.js';
import { isUuid } from '../common/request.js';
import type { SubmissionRequest } from '../common/request.js';
import { STUDENT_SUBMISSIONS } from './student-submissions.js';
import type { StudentSubmissions, StudentSubmissionStatus } from './student-submissions.js';

@Controller('v1/submissions')
@UseGuards(JwtGuard, StudentGuard)
export class StudentSubmissionsController {
  constructor(@Inject(STUDENT_SUBMISSIONS) private readonly submissions: StudentSubmissions) {}

  @Get()
  list(@Req() request: SubmissionRequest): Promise<StudentSubmissionStatus[]> {
    return this.submissions.list(request.user!.id);
  }

  @Get(':id')
  async get(
    @Req() request: SubmissionRequest,
    @Param('id') id: string,
  ): Promise<StudentSubmissionStatus> {
    const submission = isUuid(id) ? await this.submissions.get(request.user!.id, id) : null;
    if (!submission) throw new Problem('submission-not-found', 'Submission not found.');
    return submission;
  }
}
