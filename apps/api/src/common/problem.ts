import { Catch, HttpException, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import type { PublishPending } from '../../../../packages/db/src/publish.js';

// Slugs, statuses and titles come exclusively from the HTTP contract, section 2.
const problems = {
  'malformed-json': [400, 'Malformed JSON'],
  'idempotency-key-missing': [400, 'Idempotency-Key required'],
  'idempotency-key-invalid': [400, 'Invalid Idempotency-Key'],
  unauthenticated: [401, 'Authentication required'],
  'forbidden-role': [403, 'Role not allowed'],
  'lab-not-found': [404, 'Lab not found'],
  'class-not-found': [404, 'Class not found'],
  'not-found': [404, 'Not found'],
  'submission-not-found': [404, 'Submission not found'],
  'lab-not-open': [409, 'Lab not open yet'],
  'lab-closed': [409, 'Lab closed'],
  'publish-blocked': [409, 'Publish blocked'],
  'lab-published': [409, 'Lab published'],
  'appeal-not-found': [404, 'Appeal not found'],
  'lab-not-published': [409, 'Lab not published'],
  'not-a-deduction': [409, 'Not a deduction'],
  'appeal-exists': [409, 'Appeal already exists'],
  'appeal-window-closed': [409, 'Appeal window closed'],
  'appeal-decided': [409, 'Appeal already decided'],
  'appeal-not-rejected': [409, 'Appeal not rejected'],
  'source-too-large': [413, 'Source too large'],
  'unsupported-media-type': [415, 'Unsupported media type'],
  'idempotency-key-reused': [422, 'Idempotency-Key reused'],
  'validation-failed': [422, 'Invalid request body'],
  'login-rate-limited': [429, 'Too many login attempts'],
  internal: [500, 'Internal error'],
} as const;

export interface FieldError {
  pointer: string;
  detail: string;
}

export class Problem extends HttpException {
  constructor(
    slug: keyof typeof problems,
    detail: string,
    errors?: FieldError[],
    pending?: PublishPending,
    appealValidationStatus?: 400,
  ) {
    const [defaultStatus, title] = problems[slug];
    const status =
      slug === 'validation-failed' ? (appealValidationStatus ?? defaultStatus) : defaultStatus;
    super(
      {
        type: `https://leetkob.example/problems/${slug}`,
        title,
        status,
        detail,
        ...(slug === 'validation-failed' ? { errors: errors ?? [] } : {}),
        ...(slug === 'publish-blocked' ? { pending } : {}),
      },
      status,
    );
  }
}

export function internalProblem(): Problem {
  return new Problem('internal', 'The request could not be completed.');
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const problem =
      error instanceof Problem
        ? error
        : error instanceof NotFoundException
          ? new Problem('not-found', 'The requested route was not found.')
          : internalProblem();
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;
    if (problem.getStatus() === 401) response.setHeader('WWW-Authenticate', 'Bearer');
    if (problem.getStatus() === 429) response.setHeader('Cache-Control', 'no-store');
    response
      .status(problem.getStatus())
      .type('application/problem+json')
      .json(problem.getResponse());
  }
}
