// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { openLab } from './open-lab.js';
import { ReviewQueue } from './ReviewQueue.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const proposal = {
  id: 'proposal-1',
  submissionId: 'submission-1',
  labId: 'lab-1',
  labTitle: 'Lab one',
  constraint: 'Use a loop',
  deduction: 1,
  verdict: 'pass',
  evidence: [],
  reason: null,
  unsureCause: null,
  decidedBy: 'model',
  decision: 'pass',
  source: 'first line',
};
async function table(publishedAt?: string) {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json([proposal])));
  const lab = { id: 'lab-1', title: 'Lab one', ...(publishedAt ? { publishedAt } : {}) };
  render(<ReviewQueue classId="class-1" token="test-token" labs={[lab]} />);
  await screen.findByRole('table');
}

it('a lab published before this visit has a badge in the table, and no Publish inside', async () => {
  await table('2026-12-29T00:00:00.000Z');
  expect(screen.getByRole('cell', { name: 'Published' })).toBeTruthy();
  await openLab();
  expect(screen.getByRole('status').textContent).toMatch(/^Published at /);
  expect(screen.queryByRole('button', { name: 'Publish Lab one' })).toBeNull();
  expect(screen.getByText('Lab published: decisions are final.')).toBeTruthy();
});

it('a lab that is not published has no badge and can be published', async () => {
  await table();
  expect(screen.getByRole('cell', { name: 'Not published' })).toBeTruthy();
  await openLab();
  expect(screen.getByRole('button', { name: 'Publish Lab one' })).toBeTruthy();
});
