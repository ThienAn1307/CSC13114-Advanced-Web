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
        // Theo FAQ-09: the TA also reads the model's reason and the lines it suspected.
        // https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-09
        evidence: [{ line: 3, text: '    std::reverse(w.begin(), w.end());' }],
        reason: 'said violation',
        decidedBy: 'guardrail',
        unsureCause: 'unconfirmed',
      },
    ]);
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'answered']);
  });

  it("keeps the model's own unsure cause when the second call says unsure", async () => {
    const { verdicts } = await run(inTurn(answer('violation'), answer('unsure')));
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'model-unsure' });
  });

  it('keeps cause evidence-mismatch when the second violation quotes a line that is not in the code', async () => {
    const invented = [{ line: 3, text: 'std::sort(w.begin(), w.end());' }];
    const { verdicts, calls } = await run(
      inTurn(answer('violation'), answer('violation', invented)),
    );
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'evidence-mismatch' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'evidence-mismatch']);
  });

  it('keeps cause timeout when the second call runs out of time', async () => {
    const { verdicts, calls } = await run(inTurn(answer('violation'), never), 50);
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'timeout' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'timeout']);
  });

  it('keeps cause model-error when the provider fails on the second call', async () => {
    const providerDown = () => Promise.reject(new Error('503 UNAVAILABLE'));
    const { verdicts, calls } = await run(inTurn(answer('violation'), providerDown));
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'model-error' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'model-error']);
  });

  it('keeps cause bad-schema when the second answer is not the JSON asked for', async () => {
    const { verdicts, calls } = await run(
      inTurn(answer('violation'), 'I think it breaks the rule.'),
    );
    expect(verdicts[0]).toMatchObject({ verdict: 'unsure', unsureCause: 'bad-schema' });
    expect(calls.map((c) => c.outcome)).toEqual(['answered', 'bad-schema']);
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
