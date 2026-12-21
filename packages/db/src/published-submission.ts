import { and, lte, sql } from 'drizzle-orm';
import { labs, submissions } from './schema.js';

export const isLatestPublishedSubmission = and(
  lte(submissions.receivedAt, labs.publishedAt),
  sql`not exists (
    select 1 from submissions newer
    where newer.lab_id = ${submissions.labId} and newer.student_id = ${submissions.studentId}
      and newer.received_at <= ${labs.publishedAt}
      and (newer.received_at, newer.id) > (${submissions.receivedAt}, ${submissions.id})
  )`,
);
