import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useCloseOnLeave } from './close-on-leave.js';
import { ConstraintKind } from './constraint-kind.js';

/** The "New lab" button and its dialog. Closing the dialog keeps what was typed; a created lab clears it. */
export function LabForm({
  onSubmit,
  pending = false,
  error,
}: {
  onSubmit: (
    event: FormEvent<HTMLFormElement>,
    constraintCount: number,
    caseCount: number,
    created: () => void,
  ) => void;
  pending?: boolean;
  error?: string | undefined;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useCloseOnLeave(dialog);
  const [constraintCount, setConstraintCount] = useState(1);
  const [caseCount, setCaseCount] = useState(1);
  const [constraintTexts, setConstraintTexts] = useState<string[]>([]);
  const [timeError, setTimeError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    const time = (name: string) => {
      const value = form.get(name);
      return typeof value === 'string' ? Date.parse(value) : Number.NaN;
    };
    const opensAt = time('opensAt');
    const deadlineAt = time('deadlineAt');
    // The server refuses it too; saying so here names the field instead of "Invalid lab details."
    if (!Number.isNaN(opensAt) && !Number.isNaN(deadlineAt) && deadlineAt <= opensAt) {
      event.preventDefault();
      setTimeError('The deadline must be after the opening time.');
      return;
    }
    setTimeError('');
    const element = event.currentTarget;
    onSubmit(event, constraintCount, caseCount, () => {
      element.reset();
      setConstraintCount(1);
      setCaseCount(1);
      dialog.current?.close();
    });
  }

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        New lab
      </button>
      <dialog ref={dialog} aria-labelledby="new-lab-title">
        <div className="dialog-head">
          <h2 id="new-lab-title">New lab</h2>
        </div>
        <form className="stack" onSubmit={submit} onReset={() => setConstraintTexts([])}>
          <label>
            Title
            <input name="title" required maxLength={200} />
          </label>
          <label>
            Problem statement
            <textarea name="statement" required maxLength={65536} rows={5} />
          </label>
          <label>
            CPU seconds per test
            <input name="cpuLimitSeconds" type="number" min={1} max={5} defaultValue={1} required />
          </label>
          <label>
            Memory limit (MB)
            <input
              name="memoryLimitMb"
              type="number"
              min={64}
              max={512}
              defaultValue={256}
              required
            />
          </label>
          <label>
            Model calls for this lab (empty: the usual cap)
            <input name="maxModelCalls" type="number" min={1} max={1000} />
          </label>
          <h3>Constraints</h3>
          <p>
            A constraint that starts with "Do not use" or "Do not call", with each banned name in
            backticks, is checked by a hard rule: for example, Do not use `std::sort`. Put only
            names in backticks: anything else in backticks, and any other wording, sends the
            constraint to the model.
          </p>
          {Array.from({ length: constraintCount }, (_, index) => (
            <div className="stack" key={index}>
              <label>
                Constraint {index + 1}
                <textarea
                  name={`constraint-${index}`}
                  required
                  maxLength={4000}
                  placeholder="Do not use `std::sort`."
                  value={constraintTexts[index] ?? ''}
                  onChange={(event) => {
                    const next = [...constraintTexts];
                    next[index] = event.target.value;
                    setConstraintTexts(next);
                  }}
                />
              </label>
              {constraintTexts[index]?.trim() && <ConstraintKind text={constraintTexts[index]} />}
              <label>
                Deduction (points)
                <input
                  name={`deduction-${index}`}
                  type="number"
                  min={0}
                  max={10}
                  step={0.01}
                  required
                />
              </label>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="secondary"
              disabled={constraintCount >= 50}
              onClick={() => setConstraintCount(constraintCount + 1)}
            >
              Add constraint
            </button>
            {constraintCount > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setConstraintCount(constraintCount - 1);
                  setConstraintTexts(constraintTexts.slice(0, constraintCount - 1));
                }}
              >
                Remove last
              </button>
            )}
          </div>
          <h3>Hidden test cases</h3>
          {Array.from({ length: caseCount }, (_, index) => (
            <div className="stack" key={index}>
              <label>
                Test {index + 1} input
                <textarea name={`input-${index}`} />
              </label>
              <label>
                Expected output
                <textarea name={`output-${index}`} />
              </label>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="secondary"
              disabled={caseCount >= 50}
              onClick={() => setCaseCount(caseCount + 1)}
            >
              Add test
            </button>
            {caseCount > 1 && (
              <button
                type="button"
                className="secondary"
                onClick={() => setCaseCount(caseCount - 1)}
              >
                Remove last
              </button>
            )}
          </div>
          <label>
            Opens
            <input name="opensAt" type="datetime-local" required />
          </label>
          <label>
            Deadline
            <input
              name="deadlineAt"
              type="datetime-local"
              required
              aria-invalid={timeError !== ''}
              aria-describedby={timeError ? 'lab-time-error' : undefined}
            />
          </label>
          {timeError && (
            <p className="error" role="alert" id="lab-time-error">
              {timeError}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button disabled={pending}>Create lab</button>
            <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
