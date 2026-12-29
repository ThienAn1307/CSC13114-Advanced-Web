import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, request } from './api.js';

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
  prePublish?: ReactNode;
  renderAppeal?: (
    result: LabResultData,
    constraint: LabResultData['constraints'][number],
  ) => ReactNode;
}

export function LabResult({ labId, token, hasSubmission, prePublish, renderAppeal }: Props) {
  const [requested, setRequested] = useState(false);
  const [result, setResult] = useState<LabResultData | null>();
  const [error, setError] = useState('');
  const enabled = hasSubmission || requested;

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

  if (!enabled)
    return (
      <button type="button" className="secondary" onClick={() => setRequested(true)}>
        Check published mark
      </button>
    );
  return (
    <div data-lab-result={labId}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {result === null && (
        <>
          <p>No published result available yet.</p>
          {prePublish}
        </>
      )}
      {result && (
        <>
          <p aria-live="polite">
            <strong>Published mark: {(result.mark / 100).toFixed(2)} / 10</strong>
          </p>
          {!result.submissionId ? (
            <p>No submission.</p>
          ) : result.judgeStatus === 'AC' && !result.constraints.length ? (
            <p>No deductions.</p>
          ) : null}
          {result.constraints.map((constraint) => (
            <div key={constraint.constraintId}>
              <p>
                <strong>{constraint.text}</strong> ·{' '}
                {constraint.decision === 'violation'
                  ? `−${(constraint.deduction / 100).toFixed(2)} points`
                  : 'Deduction removed'}
              </p>
              <p className="preformatted">Reason: {constraint.reason ?? 'none was recorded.'}</p>
              {constraint.evidence.map(({ line, text }, index) => (
                <pre key={index}>
                  Line {line}: {text}
                </pre>
              ))}
              {renderAppeal?.(result, constraint)}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
