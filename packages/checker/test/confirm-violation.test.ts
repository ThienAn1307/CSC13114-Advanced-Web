// A violation takes points from a student, so the model must say it twice (PA#4 feedback, 18/12:
// five wrongful deductions on the held-out set). Fake model only.

import { describe, expect, it } from 'vitest';
import { check } from '../src/check.ts';
import { fakeModel, never } from './fake-model.ts';

const code = (...lines: string[]) => lines.join('\n') + '\n';
const statement = '# Reverse\n\nRead a line and print its words in reverse order.\n';
const OWN = { id: 'C2', text: 'Reverse the words with a loop you wrote yourself.', deduction: 3 };
const source = code(
  '#include <algorithm>',
  'int main() {',
  '    std::reverse(w.begin(), w.end());',
  '}',
);
const evidence = [{ line: 3, text: 'std::reverse(w.begin(), w.end());' }];
const answer = (verdict: string, lines = verdict === 'violation' ? evidence : []) =>
  JSON.stringify({ verdict, evidence: lines, reason: `said ${verdict}` });

/** A fake model that gives the answers in turn, one per call. */
const inTurn = (...replies: (string | typeof never)[]) => {
  let call = 0;
  return fakeModel((prompt, signal) => {
    const reply = replies[call++] ?? answer('pass');
    return typeof reply === 'string' ? reply : reply(prompt, signal);
  });
};

const run = async (model: ReturnType<typeof inTurn>, timeoutMs = 2000) => {
  const result = await check(
    { statement, constraints: [OWN], source },
    { modelOff: false, model, timeoutMs },
  );
  return { ...result, prompts: model.prompts };
};

describe('a violation stands only when the model says it twice', () => {
  it('keeps a violation the second call confirms, with the evidence of the first', async () => {
    const { verdicts, calls, prompts } = await run(
      inTurn(answer('violation'), answer('violation')),
    );
    expect(verdicts).toEqual([
      {
        constraintId: 'C2',
        verdict: 'violation',
        evidence: [{ line: 3, text: '    std::reverse(w.begin(), w.end());' }],
        reason: 'said violation',
        decidedBy: 'model',
      },
    ]);
    expect(calls).toHaveLength(2);
    expect(prompts[1]).toBe(prompts[0]);
  });

  it('turns a violation the second call does not repeat into unsure, cause unconfirmed', async () => {
    const { verdicts, calls } = await run(inTurn(answer('violation'), answer('pass')));
    expect(verdicts).toEqual([
      {
        constraintId: 'C2',
        verdict: 'unsure',
        evidence: [],
        decidedBy: 'guardrail',
        unsureCause: 'unconfirmed',
      },
    ]);
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'answered']);
  });

  it('turns it into unsure when the second call says unsure', async () => {
    const { verdicts } = await run(inTurn(answer('violation'), answer('unsure')));
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'unconfirmed' });
  });

  it('turns it into unsure when the second violation quotes a line that is not in the code', async () => {
    const invented = [{ line: 3, text: 'std::sort(w.begin(), w.end());' }];
    const { verdicts, calls } = await run(
      inTurn(answer('violation'), answer('violation', invented)),
    );
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'unconfirmed' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'evidence-mismatch']);
  });

  it('turns it into unsure when the second call runs out of time', async () => {
    const { verdicts, calls } = await run(inTurn(answer('violation'), never), 50);
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'unconfirmed' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'timeout']);
  });

  it('asks once for a pass', async () => {
    const { verdicts, calls } = await run(inTurn(answer('pass')));
    expect(verdicts[0]).toMatchObject({ verdict: 'pass', decidedBy: 'model' });
    expect(calls).toHaveLength(1);
  });

  it("asks once for the model's own unsure", async () => {
    const { verdicts, calls } = await run(inTurn(answer('unsure')));
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'model-unsure' });
    expect(calls).toHaveLength(1);
  });

  it('asks once when the first answer already broke a guardrail', async () => {
    const { verdicts, calls } = await run(inTurn('not json'));
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'bad-schema' });
    expect(calls).toHaveLength(1);
  });
});
