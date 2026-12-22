import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Review of #63. The logs reach Loki as OTLP records (D22): the line Loki stores is the record's
// body, a fixed code such as `judged`, and `submissionId` is structured metadata. A line filter
// (`|=`) never sees the id; a label filter does.
// https://grafana.com/docs/loki/latest/send-data/otel/
interface Panel {
  type: string;
  targets?: { expr: string }[];
}
const dashboard = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../deploy/observability/dashboard.json'), 'utf8'),
) as { panels: Panel[] };

it('the log panel finds a submission by the submissionId label, not in the line', () => {
  const logs = dashboard.panels.filter((panel) => panel.type === 'logs');
  expect(logs).toHaveLength(1);
  const expr = logs[0]!.targets![0]!.expr;
  expect(expr).toContain('| submissionId="$submission"');
  expect(expr).not.toContain('|=');
});
