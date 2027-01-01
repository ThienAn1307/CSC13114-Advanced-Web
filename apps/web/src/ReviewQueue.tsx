import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ShowHide } from './ShowHide.js';
import { BackButton, useOpened, useTable } from './table-parts.js';
import { SourceLines } from './SourceLines.js';
import { request } from './api.js';

interface Evidence {
  line: number;
  text: string;
}
const REFRESH_MS = 10_000;

export interface LabRef {
  id: string;
  title: string;
  publishedAt?: string;
}
/** The 200 body of POST /v1/labs/{labId}/publish (docs/contract/post-lab-publish.md, section 4). */
interface Published {
  publishedAt: string;
  /** Both are missing for a lab that was published before this visit. */
  decisions?: number;
  deductedConstraints?: number;
}
export interface Proposal {
  id: string;
  submissionId: string;
  labId: string;
  studentName?: string;
  labTitle: string;
  constraint: string;
  deduction: number;
  verdict: 'pass' | 'violation' | 'unsure';
  evidence: Evidence[];
  reason: string | null;
  unsureCause: string | null;
  decidedBy: string;
  decision: 'pass' | 'violation' | null;
  /** False for a pass outside the sample: a TA may decide it, but Publish does not wait for it. */
  queued?: boolean;
  reviewEvidence?: Evidence[] | null;
  source: string;
  history?: {
    reviewerId: string;
    previousDecision: string | null;
    decision: string;
    reason?: string | null;
    recordedAt: string;
  }[];
}

/** The body of POST /v1/classes/{classId}/reviews/{proposalId}/decision. */
export interface DecisionBody {
  decision: 'pass' | 'violation';
  evidence: Evidence[];
  reason?: string;
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function PublishRow({
  lab,
  token,
  published,
  onPublished,
  onBlocked,
  heading,
}: {
  heading: ReactNode;
  lab: LabRef;
  token: string;
  published: Published | undefined;
  onPublished: (labId: string, result: Published) => void;
  onBlocked: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function publish() {
    setBusy(true);
    setError('');
    try {
      onPublished(lab.id, await request<Published>(`/v1/labs/${lab.id}/publish`, token, {}));
      setConfirming(false);
    } catch (cause) {
      // A 409 publish-blocked detail already names both counts (publish.controller.ts).
      setError(cause instanceof Error ? cause.message : 'Unable to publish the lab.');
      setConfirming(false);
      await onBlocked().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="publish-row" role="group" aria-label={lab.title}>
      {heading}
      {published ? (
        <p className="published" role="status">
          Published at {new Date(published.publishedAt).toLocaleString()}
          {published.decisions === undefined || published.deductedConstraints === undefined
            ? ''
            : ` · ${plural(published.decisions, 'decision')}, ${plural(published.deductedConstraints, 'deduction')}.`}
        </p>
      ) : confirming ? (
        <div className="stack">
          <p>Grades become final, students can read them, and the lab takes no more submissions.</p>
          <div>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void publish()}>
              {busy ? 'Publishing…' : 'Confirm publish'}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="secondary"
            aria-label={`Publish ${lab.title}`}
            onClick={() => setConfirming(true)}
          >
            Publish
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const VERDICT_WORDS = { pass: 'Pass', violation: 'Violation', unsure: 'Unsure' } as const;
/** A decision of the history in words; before the first one there is none. */
const verdictWord = (decision: string | null) =>
  decision === null
    ? 'Not reviewed'
    : (VERDICT_WORDS[decision as keyof typeof VERDICT_WORDS] ?? decision);
const DECIDED_BY_WORDS: Record<string, string> = {
  model: 'by the model',
  'hard-rule': 'by a hard rule',
  guardrail: 'by a guardrail',
};
const UNSURE_WORDS: Record<string, string> = {
  'model-off': 'the model is turned off',
  'model-unsure': 'the model was not sure',
  'check-error': 'the check failed, so this constraint was not checked',
  'model-error': 'the model call failed',
  timeout: 'the model call hit its timeout',
  'bad-schema': 'the model answered in the wrong format',
  'evidence-mismatch': "the model's evidence lines do not match the code",
  'evidence-missing': 'the model gave no evidence lines',
  'cost-cap': 'the lab or the deployment has used its model calls',
  unconfirmed: 'the model found a violation once but not when asked again',
  'addressed-to-checker':
    'the model said pass, but a comment, string or name in the code talks to the grader',
};

/** The server's limit (docs/contract/get-lab-result.md). */
const MAX_REASON_LENGTH = 1000;

/**
 * The first text of the reason box: what the TA saved before, else the reason of a proposed
 * violation. A `pass` or an `unsure` gives nothing, because its reason may say the opposite (D18).
 */
function draftReason({ verdict, reason, decidedBy, history = [] }: Proposal): string {
  const saved = history.filter((entry) => entry.decision === 'violation').at(-1)?.reason;
  if (saved) return saved;
  if (verdict !== 'violation' || !reason) return '';
  if (reason.length <= MAX_REASON_LENGTH) return reason;
  // Whole words only, so half of a surrogate pair never reaches the server, which refuses it.
  if (decidedBy !== 'hard-rule')
    return `${reason.slice(0, MAX_REASON_LENGTH - 1).replace(/\s*\S*$/, '')}…`;
  // A hard rule lists every line it found, joined by '; ': keep whole entries.
  const entries = reason.split('; ');
  const cut = (kept: number) =>
    `${entries.slice(0, kept).join('; ')}; and ${entries.length - kept} more.`;
  let kept = entries.length - 1;
  while (kept > 0 && cut(kept).length > MAX_REASON_LENGTH) kept--;
  return kept > 0 ? cut(kept) : '';
}

/** The line a typed value names, or NaN: `5.0` and `1e1` are numbers to JavaScript, not here. */
const lineOf = (value: string) => (/^\d+$/.test(value) ? Number(value) : NaN);

export function EvidenceLines({ lines }: { lines: Evidence[] }) {
  if (lines.length === 0) return <p>No evidence lines.</p>;
  return (
    <ul className="evidence-lines">
      {lines.map((item) => (
        <li key={`${item.line}-${item.text}`}>
          <span>Line {item.line}</span> <code>{item.text}</code>
        </li>
      ))}
    </ul>
  );
}

export function ReviewItem({
  proposal,
  save,
  locked,
  grouped = false,
}: {
  proposal: Proposal;
  /** Saves the decision and reloads the queue; throws when the server refuses. */
  save: (id: string, body: DecisionBody) => Promise<void>;
  locked: boolean;
  grouped?: boolean;
}) {
  const [decision, setDecision] = useState('');
  const [lineNumbers, setLineNumbers] = useState(() =>
    proposal.evidence.map((item) => item.line).join(', '),
  );
  const [lineError, setLineError] = useState('');
  const [reason, setReason] = useState(() => draftReason(proposal));
  const [reasonError, setReasonError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const lines = proposal.source.split('\n');
  const typedLines = lineNumbers
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const lineErrorId = `line-error-${proposal.id}`;
  const reasonErrorId = `reason-error-${proposal.id}`;

  /** The first problem with the typed line numbers, in words, or '' when they are fine. */
  function lineProblem(values: string[]): string {
    if (decision === 'violation' && values.length === 0)
      return 'A violation needs at least one source line.';
    const wrong = values.find((value) => {
      const line = lineOf(value);
      return !Number.isSafeInteger(line) || line < 1 || line > lines.length;
    });
    return wrong === undefined
      ? ''
      : `Line ${wrong} is not in the source (lines 1 to ${lines.length}).`;
  }

  function toggleLine(line: number) {
    const rest = typedLines.filter((value) => lineOf(value) !== line);
    if (rest.length === typedLines.length) rest.push(String(line));
    setLineNumbers(rest.sort((a, b) => Number(a) - Number(b)).join(', '));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (decision !== 'pass' && decision !== 'violation') return;
    // A pass confirms nothing in the code: prefilled lines would reach the student's result.
    const values = decision === 'violation' ? typedLines : [];
    const problem = lineProblem(values);
    const missingReason = decision === 'violation' && !reason.trim();
    setLineError(problem);
    setReasonError(missingReason ? 'A violation needs a reason. The student reads it.' : '');
    setError('');
    setNotice('');
    if (problem || missingReason) return;
    setSaving(true);
    try {
      await save(proposal.id, {
        decision,
        evidence: values
          .map(Number)
          .map((line) => ({ line, text: lines[line - 1]!.replace(/\r$/, '') })),
        // The student never reads the reason of a pass, and the draft argues for a violation.
        ...(decision === 'violation' && { reason: reason.trim() }),
      });
      setNotice('Decision saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the decision.');
    } finally {
      setSaving(false);
    }
  }

  const waiting = !proposal.decision && proposal.queued !== false;
  const state = proposal.decision ?? (waiting ? 'waiting' : '');
  const deduction = `${proposal.deduction} point${proposal.deduction === 1 ? '' : 's'}`;

  return (
    <article className={`review-item ${state}`.trim()}>
      <div className="review-head">
        <h3>
          {!grouped && `${proposal.labTitle}: `}
          {proposal.constraint}
        </h3>
        <p className={waiting ? 'review-status waiting' : 'review-status'}>
          {proposal.decision ? 'Reviewed' : waiting ? 'Not reviewed' : 'Not in the review queue'}
        </p>
      </div>
      <section className="part-status" aria-label="Status">
        <dl className="facts">
          <div>
            <dt>Student</dt>
            <dd>{proposal.studentName ?? 'Student'}</dd>
          </div>
          <div>
            <dt>Proposed</dt>
            <dd>
              {VERDICT_WORDS[proposal.verdict]},{' '}
              {DECIDED_BY_WORDS[proposal.decidedBy] ?? `by ${proposal.decidedBy}`}
            </dd>
          </div>
          {proposal.verdict !== 'pass' && (
            <div>
              <dt>Deduction</dt>
              <dd>{deduction}</dd>
            </div>
          )}
          <div>
            <dt>TA decision</dt>
            <dd>{proposal.decision ? VERDICT_WORDS[proposal.decision] : 'None yet'}</dd>
          </div>
        </dl>
      </section>
      <section className="part-evidence">
        <h4>Evidence</h4>
        <div className="evidence-sides">
          <div>
            <h5>From the check</h5>
            {proposal.unsureCause && (
              <p>Unsure because {UNSURE_WORDS[proposal.unsureCause] ?? proposal.unsureCause}.</p>
            )}
            {proposal.reason && <p>{proposal.reason}</p>}
            <EvidenceLines lines={proposal.evidence} />
          </div>
          {proposal.reviewEvidence && proposal.reviewEvidence.length > 0 && (
            <div>
              <h5>From the TA</h5>
              <EvidenceLines lines={proposal.reviewEvidence} />
            </div>
          )}
        </div>
        {proposal.history && proposal.history.length > 0 && (
          <details className="fold">
            <summary>
              Decision history <ShowHide />
            </summary>
            <ul>
              {proposal.history.map((entry, index) => (
                <li key={index}>
                  {verdictWord(entry.previousDecision)} → {verdictWord(entry.decision)} ·{' '}
                  {new Date(entry.recordedAt).toLocaleString()}
                  {entry.reason && <p className="preformatted">{entry.reason}</p>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <section className="part-source">
        <h4>Submission source</h4>
        <SourceLines
          lines={lines}
          selected={new Set(typedLines.map(lineOf))}
          onToggle={toggleLine}
        />
        <small>Click a line to add it as evidence, or to remove it.</small>
      </section>
      <form className="stack part-decision" onSubmit={(event) => void submit(event)}>
        <h4>
          {locked
            ? `Final decision: ${proposal.decision ? VERDICT_WORDS[proposal.decision] : 'none'}`
            : proposal.decision
              ? 'Change your decision'
              : 'Your decision'}
        </h4>
        <label>
          Decision
          <select value={decision} onChange={(event) => setDecision(event.target.value)}>
            <option value="">Choose a decision</option>
            <option value="pass">Pass</option>
            <option value="violation">Violation</option>
          </select>
        </label>
        <label>
          Evidence line numbers
          <input
            value={lineNumbers}
            onChange={(event) => setLineNumbers(event.target.value)}
            placeholder="For example, 2, 5"
            aria-invalid={lineError !== ''}
            aria-describedby={lineError ? lineErrorId : undefined}
          />
        </label>
        {lineError && (
          <p className="error" role="alert" id={lineErrorId}>
            {lineError}
          </p>
        )}
        <label>
          Reason for the student
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={MAX_REASON_LENGTH}
            rows={3}
            aria-invalid={reasonError !== ''}
            aria-describedby={reasonError ? reasonErrorId : undefined}
          />
        </label>
        {reasonError && (
          <p className="error" role="alert" id={reasonErrorId}>
            {reasonError}
          </p>
        )}
        {locked && <p>Lab published: decisions are final.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <button disabled={!decision || locked || saving}>
          {saving ? 'Saving…' : 'Save decision'}
        </button>
      </form>
    </article>
  );
}

/** The verdicts that wait for a TA first; each group keeps the order of the server. */
const waitingFirst = (items: Proposal[]) =>
  [...items].sort((a, b) => Number(!!a.decision) - Number(!!b.decision));

/** The items on screen keep their places, so nothing moves under the hands of the TA. New ones go last. */
function inPlace(shown: Proposal[], next: Proposal[]): Proposal[] {
  const place = new Map(shown.map((item, index) => [item.id, index]));
  const last = shown.length;
  return [...next].sort((a, b) => (place.get(a.id) ?? last) - (place.get(b.id) ?? last));
}

type LabGroup = { lab: LabRef; items: Proposal[]; canPublish: boolean };

/**
 * The labs with their verdicts. They follow the order of the queue, so a lab that waits for a TA
 * comes first and never hides on a later page; labs without verdicts close the list.
 */
function byLab(items: Proposal[], labs: LabRef[]): LabGroup[] {
  const known = new Map(labs.map((lab) => [lab.id, lab]));
  const groups = new Map<string, LabGroup>();
  for (const item of items) {
    const group = groups.get(item.labId);
    if (group) group.items.push(item);
    else
      groups.set(item.labId, {
        lab: known.get(item.labId) ?? { id: item.labId, title: item.labTitle },
        items: [item],
        canPublish: known.has(item.labId),
      });
  }
  for (const lab of labs)
    if (!groups.has(lab.id)) groups.set(lab.id, { lab, items: [], canPublish: true });
  return [...groups.values()];
}

export function ReviewQueue({
  classId,
  token,
  labs = [],
  shown = true,
  onWaiting,
  onPublished,
}: {
  classId: string;
  token: string;
  labs?: LabRef[];
  /** False while the TA is on another page; coming back sorts the queue again. */
  shown?: boolean;
  /**
   * Hears how many verdicts of each lab still wait for a TA, null when the queue cannot load,
   * undefined while it loads. Must keep its identity.
   */
  onWaiting?: (perLab: Record<string, number> | null | undefined) => void;
  /** Called after a lab is published, so that the list of labs can say so too. */
  onPublished?: () => void;
}) {
  const [items, setItems] = useState<Proposal[]>([]);
  const [published, setPublished] = useState<Record<string, Published>>({});
  const { card, opened: openLab, setOpened: setOpenLab } = useOpened();
  const groups = byLab(items, labs);
  const publishedOf = (lab: LabRef): Published | undefined =>
    published[lab.id] ?? (lab.publishedAt ? { publishedAt: lab.publishedAt } : undefined);
  const { onPage, pager, bar, reset } = useTable(groups, 'labs', ({ lab }) => lab.title, {
    'Left to review': {
      'Some left': ({ items }) => items.some((item) => !item.decision),
      'All reviewed': ({ items }) => items.length > 0 && items.every((item) => item.decision),
      'No verdicts yet': ({ items }) => items.length === 0,
    },
    Status: {
      Published: ({ lab }) => publishedOf(lab) !== undefined,
      'Not published': ({ lab }) => publishedOf(lab) === undefined,
    },
  });
  const url = `/v1/classes/${classId}/reviews`;

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Only the newest reload may change the screen: an older answer that arrives late (a slow poll
  // overtaken by the reload after a save, or one for a class the TA has left) is dropped.
  const latest = useRef(0);
  // Refresh asked for a new order. Kept until a reload succeeds, which may not be the one it started.
  const sortNext = useRef(false);

  const load = useCallback(
    async (sort = false) => {
      const sequence = ++latest.current;
      if (sort) sortNext.current = true;
      try {
        const result = await request<Proposal[]>(url, token);
        if (sequence !== latest.current) return;
        if (!Array.isArray(result)) throw new Error('The review queue is not a list.');
        const sorted = sortNext.current;
        sortNext.current = false;
        setItems((current) =>
          sorted || !current.length ? waitingFirst(result) : inPlace(current, result),
        );
        setLoaded(true);
        setLoadError('');
        setUpdatedAt(new Date());
      } catch {
        if (sequence === latest.current) setLoadError('Unable to load the review queue.');
      }
    },
    [url, token],
  );

  useEffect(() => {
    latest.current += 1;
    setItems([]);
    setLoaded(false);
    setLoadError('');
    setUpdatedAt(null);
    setOpenLab('');
    reset();
    void load();
    // New verdicts arrive while the TA watches; a hidden tab does not poll. The browser may also
    // slow the timer while the window sits behind others, so coming back reloads at once.
    const reload = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    const timer = setInterval(reload, REFRESH_MS);
    window.addEventListener('focus', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [url, load, setOpenLab, reset]);

  useEffect(() => {
    if (shown) setItems(waitingFirst);
  }, [shown]);

  useEffect(() => {
    const perLab: Record<string, number> = {};
    for (const item of items)
      if (!item.decision) perLab[item.labId] = (perLab[item.labId] ?? 0) + 1;
    onWaiting?.(loadError ? null : loaded ? perLab : undefined);
    return () => onWaiting?.(undefined);
  }, [items, loadError, loaded, onWaiting]);

  /** Published in this visit, with its counts, or before it. */

  async function save(id: string, body: DecisionBody) {
    await request(`${url}/${id}/decision`, token, body);
    await load();
  }

  const opened = groups.some((group) => group.lab.id === openLab);
  const error = loadError && (
    <p className="error" role="alert">
      {loadError}
    </p>
  );

  const row = ({ lab, items: verdicts }: LabGroup) => {
    const left = verdicts.filter((item) => !item.decision).length;
    return (
      <tr key={lab.id}>
        <th scope="row">{lab.title}</th>
        <td className="wide">{verdicts.length}</td>
        <td>
          {left > 0 ? (
            <span className="waiting">{left}</span>
          ) : verdicts.length > 0 ? (
            'All reviewed'
          ) : (
            'No verdicts yet'
          )}
        </td>
        <td>
          <span className={`tag ${publishedOf(lab) ? 'neutral' : 'unpublished'}`}>
            {publishedOf(lab) ? 'Published' : 'Not published'}
          </span>
        </td>
        <td>
          <button
            type="button"
            className="secondary"
            data-open={lab.id}
            onClick={() => setOpenLab(lab.id)}
          >
            Open lab <span className="visually-hidden">{lab.title}</span>
          </button>
        </td>
      </tr>
    );
  };
  const detail = ({ lab, items: verdicts, canPublish }: LabGroup) => {
    const left = verdicts.filter((item) => !item.decision).length;
    const heading = (
      <div className="detail-title">
        <BackButton onClick={() => setOpenLab('')} />
        <span>Review queue /</span>
        <h2 tabIndex={-1}>{lab.title}</h2>
        <strong>
          {verdicts.length > 0 ? `Not reviewed: ${left} of ${verdicts.length}` : 'No verdicts yet'}
        </strong>
      </div>
    );
    return (
      // A closed lab stays mounted, so a reason typed there is still there when it opens again.
      <div className="detail" key={lab.id} hidden={openLab !== lab.id}>
        {canPublish ? (
          <PublishRow
            lab={lab}
            token={token}
            published={publishedOf(lab)}
            onPublished={(labId, result) => {
              setPublished((current) => ({ ...current, [labId]: result }));
              onPublished?.();
            }}
            onBlocked={load}
            heading={heading}
          />
        ) : (
          <div className="publish-row">{heading}</div>
        )}
        {openLab === lab.id && error}
        {verdicts.map((item) => (
          <ReviewItem
            key={item.id}
            proposal={item}
            save={save}
            locked={publishedOf(lab) !== undefined}
            grouped
          />
        ))}
      </div>
    );
  };

  return (
    <section className="card" ref={card}>
      <div hidden={opened}>
        <div className="queue-head">
          <h2>Review queue</h2>
          <div className="queue-refresh">
            {updatedAt && <small>Updated {updatedAt.toLocaleTimeString()}</small>}
            <button type="button" className="secondary" onClick={() => void load(true)}>
              Refresh
            </button>
          </div>
          <p>Verdicts are proposals. A TA must decide before any grade can be published.</p>
        </div>
        {!opened && error}
        {!loaded && !loadError && <p>Loading…</p>}
        {loaded && groups.length === 0 && <p>No proposals to review.</p>}
        {loaded && bar}
        {loaded && onPage.length > 0 && (
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Lab</th>
                <th scope="col" className="wide">
                  Verdicts
                </th>
                <th scope="col">Left to review</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>{onPage.map(row)}</tbody>
          </table>
        )}
        {loaded && pager}
      </div>
      {groups.map(detail)}
    </section>
  );
}
