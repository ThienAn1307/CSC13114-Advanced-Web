import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { StudentAppeal, TaAppeals } from './Appeals.js';
import { LabResult } from './LabResult.js';
import { ConstraintKind } from './constraint-kind.js';
import { LabForm } from './LabForm.js';
import { AllSubmissions } from './AllSubmissions.js';
import { ReviewQueue } from './ReviewQueue.js';
import { statusTone, submissionLabels } from './submission-status.js';
import { SubmissionResults } from './SubmissionResults.js';
import { VersionFooter } from './VersionFooter.js';
import { ApiError, request } from './api.js';
import { PAGES, usePage } from './pages.js';
import { observeUnauthorized, saveSession, storedSession } from './session.js';
import type { Session } from './session.js';
import './style.css';

type Classroom = { id: string; code: string; name: string };
type Lab = {
  id: string;
  title: string;
  opensAt: string;
  deadlineAt: string;
  statement?: string;
  constraints?: { id: string; text: string; deduction: number }[];
  testCases?: { input: string; expectedOutput: string }[];
};
type Submission = { id: string; labId: string; status: string; receivedAt: string };

type CardAction = 'createClass' | `addMember:${string}` | `submit:${string}`;
type CardFeedback = { pending: boolean; notice?: string; error?: string };

function ActionFeedback({ feedback }: { feedback: CardFeedback | undefined }) {
  return (
    <>
      {feedback?.notice && (
        <p className="notice" role="status">
          {feedback.notice}
        </p>
      )}
      {feedback?.error && (
        <p className="error" role="alert">
          {feedback.error}
        </p>
      )}
    </>
  );
}

/** The number next to a page's name, null when unknown. A screen reader also hears what it counts. */
function WaitingCount({ count = 0, word = '' }: { count?: number | null; word?: string }) {
  if (count === 0) return null;
  return (
    <>
      {' '}
      <span className="count">
        {count ?? '!'}{' '}
        <span className="visually-hidden">{count === null ? 'could not load' : word}</span>
      </span>
    </>
  );
}

function latestSubmission(submissions: Submission[], labId: string): Submission | undefined {
  return submissions.reduce<Submission | undefined>((latest, submission) => {
    if (submission.labId !== labId) return latest;
    if (
      !latest ||
      submission.receivedAt > latest.receivedAt ||
      (submission.receivedAt === latest.receivedAt && submission.id > latest.id)
    )
      return submission;
    return latest;
  }, undefined);
}

function isOpen(lab: Lab): boolean {
  const now = Date.now();
  return Date.parse(lab.opensAt) <= now && now <= Date.parse(lab.deadlineAt);
}

function fields(event: FormEvent<HTMLFormElement>): FormData {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

export function App() {
  const [initial] = useState(storedSession);
  const [session, setSession] = useState<Session | null>(initial?.session ?? null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<Partial<Record<CardAction, CardFeedback>>>({});
  const pendingActions = useRef(new Set<string>());
  const [notice, setNotice] = useState('');
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [classId, setClassId] = useState(initial?.classId ?? '');
  const memberAction = `addMember:${classId}` as const;
  const submitAction = `submit:${classId}` as const;
  const [labReload, setLabReload] = useState(0);
  const [pollError, setPollError] = useState('');
  const [labs, setLabs] = useState<Lab[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const page = usePage(session?.role);
  const [allSubmissions, setAllSubmissions] = useState(false);
  /** Verdicts without a TA decision, per lab id; null when the queue cannot load. */
  const [waiting, setWaiting] = useState<Record<string, number> | null>({});
  const [pendingAppeals, setPendingAppeals] = useState<number | null>(0);
  const [file, setFile] = useState<File | null>(null);
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());

  function clearSession(message = '') {
    saveSession(null, '');
    setSession(null);
    setClassId('');
    setClasses([]);
    setLabs([]);
    setSubmissions([]);
    setFile(null);
    setSubmissionKey(crypto.randomUUID());
    setNotice('');
    setFeedback({});
    pendingActions.current = new Set();
    setPollError('');
    setError(message);
  }

  useEffect(() => {
    if (!session) return;
    return observeUnauthorized((token) => {
      if (token === session.token) clearSession('Session expired, sign in again.');
    });
  }, [session]);

  useEffect(() => {
    saveSession(session, classId);
    document.title = session
      ? `${session.role.toUpperCase()} · ${session.email} · LeeTKOB`
      : 'LeeTKOB';
  }, [session, classId]);

  useEffect(() => {
    if (!session || !classId || session.role === 'admin') return;
    const refresh = () => setLabReload((current) => current + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [session, classId]);

  async function perform(action: () => Promise<void>) {
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      if (session && cause instanceof ApiError && cause.status === 401) return;
      setError(cause instanceof Error ? cause.message : 'The request failed.');
    }
  }

  async function performCard(name: CardAction, action: () => Promise<string>) {
    const active = pendingActions.current;
    if (active.has(name)) return;
    active.add(name);
    setFeedback((current) => ({ ...current, [name]: { pending: true } }));
    try {
      const notice = await action();
      if (pendingActions.current === active)
        setFeedback((current) => ({ ...current, [name]: { pending: false, notice } }));
    } catch (cause) {
      if (
        pendingActions.current === active &&
        !(cause instanceof ApiError && cause.status === 401)
      ) {
        const error = cause instanceof Error ? cause.message : 'The request failed.';
        setFeedback((current) => ({ ...current, [name]: { pending: false, error } }));
      }
    } finally {
      active.delete(name);
    }
  }

  async function refreshClasses(token: string) {
    setClasses(await request<Classroom[]>('/v1/classes', token));
  }
  async function refreshLabs(token: string, selected: string) {
    setLabs(await request<Lab[]>(`/v1/classes/${selected}/labs`, token));
  }

  useEffect(() => {
    if (!session) return;
    let active = true;
    void request<Classroom[]>('/v1/classes', session.token)
      .then((result) => {
        if (active) setClasses(result);
      })
      .catch((cause: unknown) => {
        if (active && !(cause instanceof ApiError && cause.status === 401))
          setError('Unable to load classes.');
      });
    return () => {
      active = false;
    };
  }, [session]);

  useEffect(() => {
    if (!session || !classId || session.role === 'admin') {
      setLabs([]);
      return;
    }
    let active = true;
    void request<Lab[]>(`/v1/classes/${classId}/labs`, session.token)
      .then((result) => {
        if (active) setLabs(result);
      })
      .catch((cause: unknown) => {
        if (active && !(cause instanceof ApiError && cause.status === 401))
          setError('Unable to load labs.');
      });
    return () => {
      active = false;
    };
  }, [session, classId, labReload]);

  useEffect(() => {
    if (!session || session.role !== 'student') return;
    let active = true;
    const poll = () => {
      void request<Submission[]>('/v1/submissions', session.token)
        .then((result) => {
          if (active) {
            setSubmissions(result);
            setPollError('');
          }
        })
        .catch((cause: unknown) => {
          if (active && !(cause instanceof ApiError && cause.status === 401))
            setPollError('Unable to refresh submission status.');
        });
    };
    poll();
    const interval = window.setInterval(poll, 2000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [session]);

  function login(event: FormEvent<HTMLFormElement>) {
    const form = fields(event);
    void perform(async () => {
      const result = await request<{ accessToken: string }>('/v1/auth/login', undefined, {
        email: form.get('email'),
        password: form.get('password'),
      });
      const payload = JSON.parse(
        atob(result.accessToken.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/')),
      ) as { role?: string };
      if (payload.role !== 'admin' && payload.role !== 'ta' && payload.role !== 'student')
        throw new Error('Invalid session.');
      setClassId('');
      setSession({
        token: result.accessToken,
        role: payload.role,
        email: textField(form, 'email').trim(),
      });
    });
  }

  if (!session)
    return (
      <>
        <main className="login">
          <div className="brand">
            LEE<span>TKOB</span>
          </div>
          <h1>Welcome back</h1>
          <p>Sign in to manage your C++ labs.</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <form onSubmit={login} className="stack">
            <label>
              Email
              <input name="email" type="email" autoComplete="username" required />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <button>Sign in</button>
          </form>
        </main>
        <VersionFooter />
      </>
    );

  function createClass(event: FormEvent<HTMLFormElement>) {
    const element = event.currentTarget;
    const form = fields(event);
    void performCard('createClass', async () => {
      await request('/v1/classes', session!.token, {
        code: form.get('code'),
        name: form.get('name'),
      });
      await refreshClasses(session!.token);
      element.reset();
      return 'Class created.';
    });
  }
  function addMember(event: FormEvent<HTMLFormElement>) {
    const element = event.currentTarget;
    const form = fields(event);
    const password = textField(form, 'password');
    void performCard(memberAction, async () => {
      const result = await request<{ email?: string; displayName?: string }>(
        `/v1/classes/${classId}/${session!.role === 'admin' ? 'tas' : 'students'}`,
        session!.token,
        {
          email: form.get('email'),
          displayName: form.get('displayName'),
          ...(password ? { password } : {}),
        },
      );
      element.reset();
      if (!result?.email) return 'Member added.';
      const label = result.displayName ? ` (${result.displayName})` : '';
      return `Added: ${result.email}${label}`;
    });
  }
  function createLab(
    event: FormEvent<HTMLFormElement>,
    constraintCount: number,
    caseCount: number,
  ) {
    const form = fields(event);
    const maxModelCalls = textField(form, 'maxModelCalls');
    void perform(async () => {
      await request(`/v1/classes/${classId}/labs`, session!.token, {
        title: form.get('title'),
        statement: textField(form, 'statement'),
        cpuLimitSeconds: Number(textField(form, 'cpuLimitSeconds')),
        memoryLimitMb: Number(textField(form, 'memoryLimitMb')),
        ...(maxModelCalls ? { maxModelCalls: Number(maxModelCalls) } : {}),
        constraints: Array.from({ length: constraintCount }, (_, index) => ({
          text: textField(form, `constraint-${index}`),
          deduction: Number(textField(form, `deduction-${index}`)),
        })),
        testCases: Array.from({ length: caseCount }, (_, index) => ({
          input: textField(form, `input-${index}`),
          expectedOutput: textField(form, `output-${index}`),
        })),
        opensAt: new Date(textField(form, 'opensAt')).toISOString(),
        deadlineAt: new Date(textField(form, 'deadlineAt')).toISOString(),
      });
      await refreshLabs(session!.token, classId);
      setNotice('Lab created.');
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    const element = event.currentTarget;
    const form = fields(event);
    void performCard(submitAction, async () => {
      if (!file || !file.name.toLowerCase().endsWith('.cpp'))
        throw new Error('Choose a C++ source file ending in .cpp.');
      await request(
        `/v1/labs/${textField(form, 'labId')}/submissions`,
        session!.token,
        { source: await file.text() },
        { 'Idempotency-Key': submissionKey },
      );
      setSubmissionKey(crypto.randomUUID());
      setFile(null);
      element.reset();
      return 'Submission received.';
    });
  }

  const reviews = {
    count: waiting && Object.values(waiting).reduce((sum, count) => sum + count, 0),
    word: 'not reviewed',
  };
  const appeals = { count: pendingAppeals, word: 'pending' };
  const classList = (
    <section className={session.role === 'admin' ? 'card' : 'classes'}>
      <h2>Classes</h2>
      {classes.length === 0 ? (
        <p>No classes yet.</p>
      ) : (
        <ul className="class-list">
          {classes.map((item) => (
            <li key={item.id}>
              <button
                className={classId === item.id ? 'selected' : 'class-button'}
                aria-pressed={classId === item.id}
                onClick={() => {
                  if (classId === item.id) setLabReload((current) => current + 1);
                  else {
                    setLabs([]);
                    setClassId(item.id);
                  }
                }}
              >
                {item.code}
                <small>{item.name}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {session.role === 'admin' && (
        <form className="stack" onSubmit={createClass}>
          <h3>New class</h3>
          <label>
            Class code
            <input name="code" required maxLength={100} />
          </label>
          <label>
            Name
            <input name="name" required maxLength={200} />
          </label>
          <button disabled={feedback.createClass?.pending}>
            {feedback.createClass?.pending ? 'Saving…' : 'Create class'}
          </button>
          <ActionFeedback feedback={feedback.createClass} />
        </form>
      )}
    </section>
  );
  const selectClass = (
    <section className="card">
      <h2>Select a class</h2>
      <p>Choose a class to see its available actions.</p>
    </section>
  );
  const labCard = (
    <section className="card">
      <h2>{classes.find((item) => item.id === classId)?.name}</h2>
      {session.role !== 'admin' && (
        <>
          {session.role === 'ta' && <LabForm onSubmit={createLab} />}
          <h3>Labs</h3>
          {labs.length === 0 ? (
            <p>No labs in this class.</p>
          ) : (
            <ul className="labs">
              {labs.map((lab) => {
                const latest = latestSubmission(submissions, lab.id);
                return (
                  <li key={lab.id}>
                    <strong>{lab.title}</strong>
                    {/* Not for students: a lab published early takes no more submissions. */}
                    {session.role === 'ta' && isOpen(lab) && (
                      <span className="tag neutral">Open</span>
                    )}
                    {waiting?.[lab.id] && (
                      <span className="tag waiting">{waiting[lab.id]} not reviewed</span>
                    )}
                    <span>
                      {Date.parse(lab.deadlineAt) < Date.now() ? 'Closed' : 'Closes'}{' '}
                      {new Date(lab.deadlineAt).toLocaleString()}
                    </span>
                    {lab.statement && <p className="preformatted">{lab.statement}</p>}
                    {lab.constraints && (
                      <ul>
                        {lab.constraints.map((constraint) => (
                          <li key={constraint.id}>
                            {constraint.text} · {constraint.deduction}{' '}
                            {constraint.deduction === 1 ? 'point' : 'points'}{' '}
                            <ConstraintKind text={constraint.text} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {session.role === 'student' && (
                      <LabResult
                        labId={lab.id}
                        token={session.token}
                        hasSubmission={!!latest}
                        prePublish={
                          latest &&
                          (lab.constraints?.length ?? 0) > 0 && (
                            <ul aria-label="Request an appeal">
                              {lab.constraints?.map((constraint) => (
                                <li key={constraint.id}>
                                  <strong>{constraint.text}</strong>
                                  <StudentAppeal
                                    token={session.token}
                                    submissionId={latest.id}
                                    constraintId={constraint.id}
                                    appeal={null}
                                  />
                                </li>
                              ))}
                            </ul>
                          )
                        }
                        renderAppeal={(result, constraint) =>
                          result.submissionId ? (
                            <StudentAppeal
                              token={session.token}
                              submissionId={result.submissionId}
                              constraintId={constraint.constraintId}
                              appeal={constraint.appeal}
                            />
                          ) : null
                        }
                      />
                    )}
                    {session.role === 'ta' && lab.testCases && (
                      <details>
                        <summary>Test cases ({lab.testCases.length})</summary>
                        {lab.testCases.map((testCase, index) => (
                          <div key={index}>
                            <p>Input</p>
                            <pre>{testCase.input}</pre>
                            <p>Expected output</p>
                            <pre>{testCase.expectedOutput}</pre>
                          </div>
                        ))}
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
  const memberCard = (
    <section className="card">
      <h2>Add {session.role === 'admin' ? 'a TA' : 'a student'}</h2>
      <p>For a new account, provide a password. Existing accounts keep their current password.</p>
      <form className="stack" onSubmit={addMember}>
        <label>
          Email
          <input name="email" type="email" required />
        </label>
        <label>
          Display name
          <input name="displayName" required maxLength={200} />
        </label>
        <label>
          Initial password <small>(new accounts, at least 12 characters)</small>
          <input name="password" type="password" minLength={12} autoComplete="new-password" />
        </label>
        <button disabled={feedback[memberAction]?.pending}>
          {feedback[memberAction]?.pending ? 'Saving…' : 'Add member'}
        </button>
        <ActionFeedback feedback={feedback[memberAction]} />
      </form>
    </section>
  );
  const submitCard = (
    <section className="card">
      <h2>Submit a solution</h2>
      {/* Theo FAQ-06: https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-06 */}
      <p>
        Your code is reviewed by automated rules and a model. The model receives the lab statement,
        constraints, and code with comments and your identity removed. The model does not decide
        your grade: the TA reviews the result before grades are published. The free Gemini service
        may allow Google reviewers to inspect the stripped code.
      </p>
      <form className="stack" onSubmit={submit}>
        <label>
          Lab
          <select
            name="labId"
            disabled={feedback[submitAction]?.pending}
            required
            defaultValue=""
            onChange={() => setSubmissionKey(crypto.randomUUID())}
          >
            <option value="" disabled>
              Choose a lab
            </option>
            {labs.map((lab) => (
              <option key={lab.id} value={lab.id}>
                {lab.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          C++ file
          <input
            type="file"
            accept=".cpp"
            disabled={feedback[submitAction]?.pending}
            required
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setSubmissionKey(crypto.randomUUID());
            }}
          />
        </label>
        <button disabled={labs.length === 0 || feedback[submitAction]?.pending}>
          {feedback[submitAction]?.pending ? 'Saving…' : 'Submit'}
        </button>
        <ActionFeedback feedback={feedback[submitAction]} />
      </form>
    </section>
  );
  const submissionsCard = (
    <section className="card" aria-live="polite">
      <h2>Submission status</h2>
      {pollError && (
        <p className="error" role="alert">
          {pollError}
        </p>
      )}
      {submissions.length === 0 ? (
        <p>No submissions yet.</p>
      ) : (
        <ul className="labs">
          {submissions.map((submission) => (
            <li key={submission.id}>
              <strong className={`tag ${statusTone(submission.status)}`}>
                {submissionLabels[submission.status] ?? 'Status unavailable'}
              </strong>
              <span>{labs.find((lab) => lab.id === submission.labId)?.title ?? 'Lab'}</span>
              {latestSubmission(submissions, submission.labId)?.id === submission.id && (
                <small>Latest submission</small>
              )}
              <span>
                {new Date(submission.receivedAt).toLocaleString()} · <code>{submission.id}</code>
              </span>
              {submission.status !== 'failed' && (
                <SubmissionResults
                  submissionId={submission.id}
                  token={session.token}
                  status={submission.status}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <>
      <header>
        <div className="brand">
          LEE<span>TKOB</span>
        </div>
        <div>
          {session.role.toUpperCase()} · {session.email}{' '}
          <button className="quiet" onClick={() => clearSession()}>
            Sign out
          </button>
        </div>
      </header>
      <main>
        {session.role === 'admin' ? (
          <div className="intro">
            <p className="eyebrow">{session.email}</p>
            <h1>Administration</h1>
            <p>Classes, labs and submissions in one place.</p>
          </div>
        ) : (
          <>
            <div className="workspace-head">
              <h1>{session.role === 'ta' ? 'Teaching workspace' : 'My labs'}</h1>
              {classList}
            </div>
            <nav className="pages" aria-label="Pages">
              {PAGES[session.role].map(({ id, title }) => (
                <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
                  {title}
                  <WaitingCount
                    {...(id === 'review' ? reviews : id === 'appeals' ? appeals : {})}
                  />
                </a>
              ))}
            </nav>
          </>
        )}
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
        {session.role === 'admin' ? (
          <div className="layout">
            {classList}
            <div className="stack">
              {classId ? (
                <>
                  {labCard}
                  {memberCard}
                </>
              ) : (
                selectClass
              )}
            </div>
          </div>
        ) : (
          <>
            {!classId && page !== 'submissions' && selectClass}
            {classId && (
              <div className="stack" hidden={page !== 'labs'}>
                {session.role === 'student' && submitCard}
                {labCard}
              </div>
            )}
            {/* Hidden, not removed: a decision being typed survives a visit to another page. */}
            {classId && session.role === 'ta' && (
              <>
                <div hidden={page !== 'review'}>
                  <div className="views" role="group" aria-label="What to review">
                    <button
                      type="button"
                      className="secondary"
                      aria-pressed={!allSubmissions}
                      onClick={() => setAllSubmissions(false)}
                    >
                      Review queue
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      aria-pressed={allSubmissions}
                      onClick={() => setAllSubmissions(true)}
                    >
                      All submissions
                    </button>
                  </div>
                  <div hidden={!allSubmissions}>
                    <AllSubmissions
                      key={classId}
                      classId={classId}
                      token={session.token}
                      labs={labs}
                      shown={page === 'review' && allSubmissions}
                    />
                  </div>
                  <div hidden={allSubmissions}>
                    <ReviewQueue
                      classId={classId}
                      token={session.token}
                      labs={labs}
                      shown={page === 'review' && !allSubmissions}
                      onWaiting={setWaiting}
                    />
                  </div>
                </div>
                <div hidden={page !== 'appeals'}>
                  <TaAppeals
                    classId={classId}
                    token={session.token}
                    onPending={setPendingAppeals}
                  />
                </div>
                <div hidden={page !== 'students'}>{memberCard}</div>
              </>
            )}
            {session.role === 'student' && (
              <div hidden={page !== 'submissions'}>{submissionsCard}</div>
            )}
          </>
        )}
      </main>
      <VersionFooter />
    </>
  );
}
