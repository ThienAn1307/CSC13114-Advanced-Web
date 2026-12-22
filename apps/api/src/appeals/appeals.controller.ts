import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  decideAppeal,
  fileAppeal,
  listAppeals,
  reopenAppeal,
} from '../../../../packages/db/src/appeals.js';
import type { Database } from '../../../../packages/db/src/submission-data.js';
import { JwtGuard } from '../auth/auth.module.js';
import { Problem } from '../common/problem.js';
import { isUuid } from '../common/request.js';
import type { SubmissionRequest } from '../common/request.js';

export const APPEALS_DB = Symbol('APPEALS_DB');

const detail = {
  'validation-failed': 'Invalid appeal request.',
  'submission-not-found': 'Submission not found.',
  'lab-not-published': 'Wait until the lab is published to appeal a deduction.',
  'not-a-deduction':
    'There is no confirmed deduction for that constraint on the counted submission.',
  'appeal-exists': 'There is already an appeal for this deduction.',
  'appeal-window-closed': 'The seven-day appeal window has closed.',
  'class-not-found': 'Class not found.',
  'appeal-not-found': 'Appeal not found.',
  'appeal-decided': 'This appeal already has a decision.',
  'appeal-not-rejected': 'Only a rejected appeal can be reopened.',
} as const;

function fail(kind: keyof typeof detail): never {
  throw new Problem(kind, detail[kind]);
}
function objectBody(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Problem('validation-failed', 'Invalid appeal request.', [
      { pointer: '', detail: 'Expected a JSON object.' },
    ]);
  }
  return body as Record<string, unknown>;
}
function appealReason(body: Record<string, unknown>): string {
  if (body.reason === undefined || (typeof body.reason === 'string' && body.reason.trim() === '')) {
    // The Appeal contract uses 400 for this field; existing routes keep 422.
    throw new Problem(
      'validation-failed',
      'A reason is required.',
      [{ pointer: '/reason', detail: 'Write a reason for the appeal action.' }],
      undefined,
      400,
    );
  }
  if (
    typeof body.reason !== 'string' ||
    body.reason.includes(String.fromCharCode(0)) ||
    !/^[^\uD800-\uDFFF]*$/u.test(body.reason)
  ) {
    throw new Problem('validation-failed', 'Invalid appeal request.', [
      { pointer: '/reason', detail: 'Expected valid Unicode text.' },
    ]);
  }
  return body.reason;
}
function uuidField(value: unknown, name: string): string {
  if (!isUuid(value)) {
    throw new Problem('validation-failed', 'Invalid appeal request.', [
      { pointer: `/${name}`, detail: 'Expected a UUID.' },
    ]);
  }
  return value;
}
function requireRole(request: SubmissionRequest, role: 'student' | 'ta') {
  if (request.user?.role !== role) {
    throw new Problem(
      'forbidden-role',
      role === 'student' ? 'Only students may file an appeal.' : 'Only TAs may manage appeals.',
    );
  }
  return request.user.id;
}

@Controller('v1')
@UseGuards(JwtGuard)
export class AppealsController {
  constructor(@Inject(APPEALS_DB) private readonly database: Database | null) {}

  private get db(): Database {
    if (!this.database) throw new Problem('internal', 'Appeal data is unavailable.');
    return this.database;
  }

  @Post('appeals')
  async create(@Req() request: SubmissionRequest, @Body() body: unknown) {
    const studentId = requireRole(request, 'student');
    const input = objectBody(body);
    const reason = appealReason(input);
    const submissionId = uuidField(input.submissionId, 'submissionId');
    const constraintId = uuidField(input.constraintId, 'constraintId');
    const outcome = await fileAppeal(this.db, {
      studentId,
      submissionId,
      constraintId,
      reason,
      now: request.receivedAt,
    });
    if (outcome.kind !== 'ok') return fail(outcome.kind);
    return outcome.appeal;
  }

  @Get('classes/:classId/appeals')
  async list(@Req() request: SubmissionRequest, @Param('classId') classId: string) {
    const taId = requireRole(request, 'ta');
    if (!isUuid(classId)) return fail('class-not-found');
    const outcome = await listAppeals(this.db, { classId, taId });
    if (outcome.kind !== 'ok') return fail(outcome.kind);
    return { appeals: outcome.appeals };
  }

  @Post('appeals/:appealId/decision')
  @HttpCode(200)
  async decide(
    @Req() request: SubmissionRequest,
    @Param('appealId') appealId: string,
    @Body() body: unknown,
  ) {
    const taId = requireRole(request, 'ta');
    const input = objectBody(body);
    const reason = appealReason(input);
    const { decision } = input;
    if (decision !== 'accepted' && decision !== 'rejected') {
      throw new Problem('validation-failed', 'Invalid appeal request.', [
        { pointer: '/decision', detail: 'Expected accepted or rejected.' },
      ]);
    }
    if (!isUuid(appealId)) return fail('appeal-not-found');
    const outcome = await decideAppeal(this.db, {
      appealId,
      taId,
      decision,
      reason,
      now: request.receivedAt,
    });
    if (outcome.kind !== 'ok') return fail(outcome.kind);
    return outcome.appeal;
  }

  @Post('appeals/:appealId/reopen')
  @HttpCode(200)
  async reopen(
    @Req() request: SubmissionRequest,
    @Param('appealId') appealId: string,
    @Body() body: unknown,
  ) {
    const taId = requireRole(request, 'ta');
    const reason = appealReason(objectBody(body));
    if (!isUuid(appealId)) return fail('appeal-not-found');
    const outcome = await reopenAppeal(this.db, {
      appealId,
      taId,
      reason,
      now: request.receivedAt,
    });
    if (outcome.kind !== 'ok') return fail(outcome.kind);
    return outcome.appeal;
  }
}
