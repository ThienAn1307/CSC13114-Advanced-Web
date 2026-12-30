import { Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/auth.module.js';
import { Problem } from '../common/problem.js';
import { isUuid } from '../common/request.js';
import type { SubmissionRequest } from '../common/request.js';
import type { PublishPending } from '../../../../packages/db/src/publish.js';
import { REVIEWS } from './reviews.controller.js';
import type { ReviewReader } from './reviews.controller.js';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** One sentence about this call; the numbers are in `pending` (post-lab-publish.md, section 3). */
function blockedDetail({ unreviewed, pipeline }: PublishPending): string {
  const parts: string[] = [];
  if (unreviewed > 0)
    parts.push(`${plural(unreviewed, 'verdict has', 'verdicts have')} no TA decision.`);
  if (pipeline > 0)
    parts.push(
      `${plural(pipeline, 'submission is', 'submissions are')} still being judged or checked.`,
    );
  return parts.join(' ');
}

@Controller('v1/labs')
@UseGuards(JwtGuard)
export class PublishController {
  constructor(@Inject(REVIEWS) private readonly reviews: ReviewReader) {}

  /** docs/contract/get-lab-reviews.md */
  @Get(':labId/reviews')
  async labReviews(@Req() request: SubmissionRequest, @Param('labId') labId: string) {
    if (request.user!.role !== 'ta')
      throw new Problem('forbidden-role', 'Only TAs may review verdicts.');
    const result = isUuid(labId) ? await this.reviews.labReviews(request.user!, labId) : null;
    if (!result) throw new Problem('lab-not-found', 'Lab not found.');
    return result;
  }

  // No request body is read: the route does not look at it, and app.ts does not parse it.
  @Post(':labId/publish')
  @HttpCode(200)
  async publish(@Req() request: SubmissionRequest, @Param('labId') labId: string) {
    if (request.user!.role !== 'ta')
      throw new Problem('forbidden-role', 'Only TAs may publish a lab.');
    const result = isUuid(labId)
      ? await this.reviews.publish(request.user!, labId)
      : { kind: 'not-found' as const };
    if (result.kind === 'not-found') throw new Problem('lab-not-found', 'Lab not found.');
    if (result.kind === 'blocked')
      throw new Problem(
        'publish-blocked',
        blockedDetail(result.pending),
        undefined,
        result.pending,
      );
    return {
      labId: result.labId,
      publishedAt: result.publishedAt.toISOString(),
      decisions: result.decisions,
      deductedConstraints: result.deductedConstraints,
    };
  }
}
