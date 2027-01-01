import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, request } from './api.js';
import { formatDeduction, points } from './Appeals.js';
import { EvidenceLines } from './ReviewQueue.js';

export type LabResultData = {
  labId: string;
  publishedAt: string;
  submissionId: string | null;
  judgeStatus: string | null;
  mark: number;
  constraints: {
    constraintId: string;
    text: string;
    decision: 'violation' | 'pass';
    deduction: number;
    evidence: { line: number; text: string }[];
    /** Null for a decision saved before the TA's form asked for a reason. */
    reason: string | null;
    appeal: null | {
      appealId: string;
      status: 'pending' | 'accepted' | 'rejected';
      reason: string;
      decisionReason: string | null;
      previousMark: number | null;
      newMark: number | null;
    };
  }[];
};

interface Props {
  labId: string;
  token: string;
  hasSubmission: boolean;
  renderAppeal?: (
    result: LabResultData,
    constraint: LabResultData['constraints'][number],
  ) => ReactNode;
}

/** Polls the published result: undefined while it loads, null while there is none. */
function useResult(labId: string, token: string, enabled: boolean) {
  const [result, setResult] = useState<LabResultData | null>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await request<LabResultData>(`/v1/labs/${labId}/result`, token);
        if (!active) return;
        setResult(next);
        setError('');
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 404) {
          setResult(null);
          setError('');
        } else {
          setError('Unable to refresh the published result.');
          if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
            setResult(undefined);
            return;
          }
        }
      }
      // Schedule only after the previous request settles, never letting an older poll win.
      if (active) timer = window.setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [enabled, labId, token]);

  return { result, error };
}

/** The published mark in a cell of the table of labs. */
export function PublishedMark({ labId, token }: { labId: string; token: string }) {
  const { result, error } = useResult(labId, token, true);
  if (result) return <strong>{points(result.mark)} / 10</strong>;
  if (error) return <>Could not load</>;
  return result === null ? <>Not published yet</> : <>Loading…</>;
}

const FULL_MARK = 1000;

/** How the deductions lead to the mark, or null when they do not explain it. */
function explain({ judgeStatus, mark, constraints }: LabResultData) {
  const deducted = constraints
    .filter(({ decision }) => decision === 'violation')
    .reduce((sum, { deduction }) => sum + deduction, 0);
  if (judgeStatus !== 'AC' || FULL_MARK - deducted !== mark) return null;
  return deducted
    ? `${points(FULL_MARK)} full mark, ${points(deducted)} deducted`
    : 'Full mark, nothing deducted';
}

export function LabResult({ labId, token, hasSubmission, renderAppeal }: Props) {
  const [requested, setRequested] = useState(false);
  const enabled = hasSubmission || requested;
  const { result, error } = useResult(labId, token, enabled);

  if (!enabled)
    return (
      <>
        <h3>Result</h3>
        <button type="button" className="secondary" onClick={() => setRequested(true)}>
          Check published mark
        </button>
      </>
    );
  const explanation = result && explain(result);
  return (
    <div data-lab-result={labId}>
      {result && (
        <div className="dialog-head mark-head">
          <p aria-live="polite">
            <strong className="visually-hidden">Published mark: {points(result.mark)} / 10</strong>
            <span className="large-mark" aria-hidden="true">
              Published mark <b>{points(result.mark)}</b> / 10
            </span>
          </p>
          {explanation && <p>{explanation}</p>}
        </div>
      )}
      <h3>Result</h3>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {result === null && <p>No published result available yet.</p>}
      {result && (
        <>
          {!result.submissionId ? (
            <p>No submission.</p>
          ) : result.judgeStatus === 'AC' && !result.constraints.length ? (
            <p>No deductions.</p>
          ) : null}
          {result.constraints.map((constraint) => (
            <div className={`deduction ${constraint.decision}`} key={constraint.constraintId}>
              {constraint.decision === 'violation' ? (
                <p>
                  <span className="visually-hidden">{formatDeduction(constraint.deduction)}</span>
                  <span aria-hidden="true">
                    <mark>−{points(constraint.deduction)}</mark> <small>points</small>
                  </span>
                </p>
              ) : (
                <p>
                  <mark>Deduction removed</mark>
                </p>
              )}
              <div className="stack">
                <p>
                  <strong>{constraint.text}</strong>
                </p>
                <p className="preformatted">Reason: {constraint.reason ?? 'none was recorded.'}</p>
                {constraint.evidence.length > 0 && <EvidenceLines lines={constraint.evidence} />}
                {renderAppeal?.(result, constraint)}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
