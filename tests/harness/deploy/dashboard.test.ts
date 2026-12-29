import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Review of #63. The logs reach Loki as OTLP records (D22): the line Loki stores is the record's
// body, a fixed code such as `judged`, and `submissionId` is structured metadata. A line filter
// (`|=`) never sees the id; a label filter does.
// https://grafana.com/docs/loki/latest/send-data/otel/
interface Panel {
  type: string;
  title?: string;
  targets?: { expr?: string; query?: string; queryType?: string }[];
  fieldConfig?: { defaults: { links?: { url: string }[] } };
}
const dashboard = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../deploy/observability/dashboard.json'), 'utf8'),
) as { panels: Panel[]; templating: { list: { name: string; type: string }[] } };

it('the log panel finds a submission by the submissionId label, not in the line', () => {
  const logs = dashboard.panels.filter((panel) => panel.type === 'logs');
  expect(logs).toHaveLength(1);
  const expr = logs[0]!.targets![0]!.expr;
  expect(expr).toContain('| submissionId="$submission"');
  expect(expr).not.toContain('|=');
});

// Markers get a Viewer account (D22), and Grafana's Viewer role has no `datasources:explore`: a
// trace that opens only in Explore is one they cannot read. The dashboard must show it.
it('a Viewer opens the trace of a submission without Explore', () => {
  const variable = dashboard.templating.list.find(({ name }) => name === 'trace');
  expect(variable?.type).toBe('textbox');

  const traces = dashboard.panels.filter((panel) => panel.type === 'traces');
  expect(traces).toHaveLength(1);
  expect(traces[0]!.targets![0]).toMatchObject({ queryType: 'traceql', query: '$trace' });

  // The judge logs one line per submission, inside the trace that began with the POST.
  const finder = dashboard.panels.find((panel) => panel.type === 'table');
  const expr = finder?.targets?.[0]?.expr ?? '';
  expect(expr).toContain('sum by (trace_id)');
  expect(expr).toContain('{service_name="leetkob-judge"} | submissionId="$submission"');
  const link = finder?.fieldConfig?.defaults.links?.[0]?.url ?? '';
  expect(link).toContain('var-trace=${__value.text}');
  expect(link).toContain('var-submission=${submission}');
  expect(JSON.stringify(dashboard)).not.toContain('/explore');
});

// `submissionId=""` also matches every line without that label, such as the health checks.
it('an empty submission box finds no line, and the rows say what to type', () => {
  for (const type of ['logs', 'table']) {
    const expr = dashboard.panels.find((panel) => panel.type === type)?.targets?.[0]?.expr;
    expect(expr).toContain('| submissionId="$submission" | submissionId!=""');
  }
  const rows = dashboard.panels.filter((panel) => panel.type === 'row').map(({ title }) => title);
  expect(rows).toContain('Logs of one submission: type its id in the box at the top');
  expect(rows).toContain(
    'Trace of one submission: type its id at the top, then click the trace id',
  );
});

// Over a long range Grafana asks for one point every few minutes, and a short peak falls between.
it('the queue panels keep a short peak over a long range', () => {
  const exprs = dashboard.panels.flatMap((panel) => panel.targets ?? []).map(({ expr }) => expr);
  for (const metric of ['leetkob_queue_depth', 'leetkob_queue_oldest_age_seconds'])
    expect(exprs).toContain(`max by (queue) (max_over_time(${metric}[$__rate_interval]))`);
});
