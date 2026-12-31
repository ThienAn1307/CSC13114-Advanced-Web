import { useEffect, useState } from 'react';
import { ApiError, request } from './api.js';

export interface AppealView {
  appealId: string;
  status: 'pending' | 'rejected' | 'accepted';
  reason: string;
  decisionReason: string | null;
  previousMark?: number | null;
  newMark?: number | null;
}

interface AppealRow extends AppealView {
  studentName: string;
  labTitle: string;
  constraintText: string;
  decision: 'pass' | 'violation';
  deduction: number;
  evidence: { line: number; text: string }[];
  createdAt: string;
  history?: {
    action: 'accepted' | 'rejected' | 'reopened';
    taName: string;
    reason: string;
    recordedAt: string;
  }[];
}

const points = (amount: number) => (amount / 100).toFixed(2);
export const formatDeduction = (amount: number) => `−${points(amount)} points`;

function problem(cause: unknown) {
  if (!(cause instanceof Error)) return 'The request could not be completed.';
  const title = 'title' in cause && typeof cause.title === 'string' ? cause.title : '';
  const detail =
    'detail' in cause && typeof cause.detail === 'string' ? cause.detail : cause.message;
  return title && title !== detail ? `${title}: ${detail}` : detail || title;
}

const labels = { pending: 'Pending', rejected: 'Rejected', accepted: 'Accepted' };
const steps = { rejected: 'Rejected', reopened: 'Reopened', accepted: 'Accepted' };
function Outcome({ appeal }: { appeal: AppealView }) {
  return (
    <div aria-live="polite">
      <strong>{labels[appeal.status]}</strong>
      {appeal.decisionReason && <p className="preformatted">{appeal.decisionReason}</p>}
      {appeal.status === 'accepted' && appeal.previousMark != null && appeal.newMark != null && (
        <p>
          Mark: {points(appeal.previousMark)} → {points(appeal.newMark)}
        </p>
      )}
    </div>
  );
}

interface StudentProps {
  token: string;
  submissionId: string;
  constraintId: string;
  appeal: AppealView | null;
  onChange?: () => void;
  /** A reason typed before, and who keeps it when this form goes away. */
  draft?: string | undefined;
  onDraft?: (reason: string) => void;
}

/** The parent polls /result, including appeals whose deduction has been removed. */
export function StudentAppeal(props: StudentProps) {
  return <StudentForm key={props.submissionId + ':' + props.constraintId} {...props} />;
}

function StudentForm({
  token,
  submissionId,
  constraintId,
  appeal,
  onChange,
  draft = '',
  onDraft,
}: StudentProps) {
  const [open, setOpen] = useState(draft !== '');
  const [reason, setText] = useState(draft);
  const setReason = (text: string) => {
    setText(text);
    onDraft?.(text);
  };
  const [sent, setSent] = useState<AppealView | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const current = appeal ?? sent;
  if (current) return <Outcome appeal={current} />;
  if (!open)
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Appeal
      </button>
    );

  async function submit() {
    if (sending || !reason.trim()) return;
    setSending(true);
    setError('');
    try {
      const filed = await request<AppealView>('/v1/appeals', token, {
        submissionId,
        constraintId,
        reason,
      });
      setSent(filed);
      onChange?.();
    } catch (cause) {
      setError(problem(cause));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label>
        Appeal reason
        <textarea
          required
          disabled={sending}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div>
        <button
          className="secondary"
          type="button"
          disabled={sending}
          onClick={() => {
            setOpen(false);
            setError('');
            setReason('');
          }}
        >
          Cancel
        </button>
        <button disabled={sending || !reason.trim()}>
          {sending ? 'Sending…' : 'Submit appeal'}
        </button>
      </div>
    </form>
  );
}

const REFRESH_MS = 10_000;

interface TaProps {
  token: string;
  classId: string;
  /** Hears how many appeals are pending, null when the list cannot load. Must keep its identity. */
  onPending?: (count: number | null) => void;
}
export function TaAppeals(props: TaProps) {
  return <Queue key={props.classId} {...props} />;
}

function Queue({ token, classId, onPending }: TaProps) {
  const [rows, setRows] = useState<AppealRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState('');

  function refresh(message = '') {
    setConflict(message);
    setLoading(true);
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    let active = true;
    void request<{ appeals: AppealRow[] }>(`/v1/classes/${classId}/appeals`, token)
      .then(({ appeals }) => {
        if (!active) return;
        if (!Array.isArray(appeals)) throw new Error('Unable to load the appeal list.');
        // The server groups pending first. Keep its creation order and tie-breaks on refresh.
        setRows(appeals);
        setError('');
      })
      .catch((cause: unknown) => {
        // The rows stay: a TA may be typing a reason in one of them.
        if (active) setError(problem(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [classId, token, revision]);

  useEffect(() => {
    // Without setLoading, so the reason being typed is not disabled every few seconds.
    const reload = () => {
      if (document.visibilityState !== 'hidden') setRevision((value) => value + 1);
    };
    const timer = setInterval(reload, REFRESH_MS);
    window.addEventListener('focus', reload);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', reload);
    };
  }, []);

  const pending = rows.filter((row) => row.status === 'pending').length;
  useEffect(() => {
    onPending?.(error ? null : pending);
    return () => onPending?.(0);
  }, [pending, error, onPending]);

  async function decide(appealId: string, action: Action, reason: string) {
    if (loading || saving || !reason.trim()) return;
    setSaving(true);
    try {
      const route = action === 'reopen' ? 'reopen' : 'decision';
      const body = action === 'reopen' ? { reason } : { decision: action, reason };
      await request(`/v1/appeals/${appealId}/${route}`, token, body);
      refresh();
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.status !== 409) throw cause;
      refresh(problem(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card" aria-busy={loading}>
      <h2>Appeals ({pending} pending)</h2>
      <button
        className="secondary"
        type="button"
        disabled={loading || saving}
        onClick={() => refresh()}
      >
        Refresh
      </button>
      {loading && <p>Loading appeals…</p>}
      {conflict && (
        <p className="error" role="alert">
          {conflict}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && !rows.length && <p>No appeals yet.</p>}
      {rows.map((row) => (
        <TaItem
          key={row.appealId + ':' + row.status}
          row={row}
          decide={decide}
          disabled={loading || saving}
        />
      ))}
    </section>
  );
}

type Action = 'accepted' | 'rejected' | 'reopen';
function TaItem({
  row,
  decide,
  disabled,
}: {
  row: AppealRow;
  decide: (id: string, action: Action, reason: string) => Promise<void>;
  disabled: boolean;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);
  const deduction = formatDeduction(row.deduction);

  async function submit(action: Action) {
    if (busy || disabled || !reason.trim()) return;
    if (
      action === 'accepted' &&
      !window.confirm(
        `Remove ${deduction} for ${row.studentName} in ${row.labTitle} and update the published mark?`,
      )
    )
      return;
    if (
      action === 'reopen' &&
      !window.confirm(
        `Reopen this appeal for ${row.studentName}? It returns to pending. The deduction of ${deduction} stays until accepted.`,
      )
    )
      return;
    setBusy(action);
    setError('');
    try {
      await decide(row.appealId, action, reason);
    } catch (cause) {
      setError(problem(cause));
    } finally {
      setBusy(null);
    }
  }

  function actionButton(action: Action, text: string) {
    return (
      <button
        type="button"
        className={action === 'rejected' ? 'secondary' : undefined}
        disabled={disabled || busy !== null || !reason.trim()}
        onClick={() => void submit(action)}
      >
        {busy === action ? 'Saving…' : text}
      </button>
    );
  }

  return (
    <article className="review-item">
      <h3>
        {row.studentName} · {row.labTitle}
      </h3>
      <p className="preformatted">{row.constraintText}</p>
      <p>
        TA decision:{' '}
        {row.decision === 'pass'
          ? 'Requirement met · Deduction removed'
          : `Violation confirmed · ${deduction}`}
      </p>
      {row.evidence.length > 0 && (
        <ul>
          {row.evidence.map((item) => (
            <li key={item.line} className="preformatted">
              Line {item.line}: {item.text}
            </li>
          ))}
        </ul>
      )}
      <strong>Student reason</strong>
      <p className="preformatted">{row.reason}</p>
      <Outcome appeal={row} />
      {row.history && row.history.length > 0 && (
        <details open>
          <summary>Decision history</summary>
          <ol>
            {row.history.map((step, index) => (
              <li key={index} data-testid="appeal-step">
                {steps[step.action]} by {step.taName} · {new Date(step.recordedAt).toLocaleString()}
                <p className="preformatted">{step.reason}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
      {row.status !== 'accepted' && (
        <div className="stack">
          <label>
            TA reason
            <textarea
              required
              value={reason}
              disabled={disabled || !!busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div>
            {row.status === 'rejected' ? (
              actionButton('reopen', 'Reopen')
            ) : (
              <>
                {actionButton('rejected', 'Reject')}
                {actionButton('accepted', 'Accept')}
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
