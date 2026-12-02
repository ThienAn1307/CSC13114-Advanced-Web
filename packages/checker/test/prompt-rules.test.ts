// PA#4 criterion 2: the general rules in the prompt. Fake model only.
// A rule here says how to read a constraint; it never names a solution of the dev set or quotes its code
// (PA#4 rubric: a prompt tuned to the dev set shows up on the held-out set).

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check } from '../src/check.ts';
import { buildPrompt } from '../src/prompt.ts';
import { fakeModel } from './fake-model.ts';

const answer = JSON.stringify({ verdict: 'pass', evidence: [], reason: 'ok' });
const IN_PLACE = {
  id: 'C1',
  text: 'Do the work in place, inside the variable that holds the data. Do not build the result in a second buffer.',
  deduction: 3,
};

/** The prompt the model gets for a one-line submission, as the worker would send it. */
async function promptFor(source: string): Promise<string> {
  const model = fakeModel(() => answer);
  await check(
    { statement: 'Do something.', constraints: [IN_PLACE], source },
    { modelOff: false, model, timeoutMs: 2000 },
  );
  return model.prompts[0]!;
}

describe('the rule about where input is read into', () => {
  it('tells the model that the variable the input is read into is the place that holds the data', async () => {
    const prompt = await promptFor('int main() {}\n');
    expect(prompt).toMatch(
      /where the program reads its input into is the place that holds the data/i,
    );
  });

  it('says that working there is not a second buffer, and that only what the code adds besides it is', async () => {
    const prompt = await promptFor('int main() {}\n');
    expect(prompt).toMatch(/inside that variable, array or container, is working in place/i);
    expect(prompt).toMatch(/only when the code creates it besides the one that holds the data/i);
  });
});

describe('the rule about reading the input a piece at a time', () => {
  it('says the program may read a word, a number or a line at a time into one variable', async () => {
    const prompt = await promptFor('int main() {}\n');
    expect(prompt).toMatch(/read its input a piece at a time \(a word, a number, a line\)/i);
    expect(prompt).toMatch(/the variable a piece is read into holds that piece/i);
  });

  it('says a constraint to work in the container that holds the data does not ask for one container', async () => {
    const prompt = await promptFor('int main() {}\n');
    expect(prompt).toMatch(
      /does not ask the program to read all the input into one container first/i,
    );
  });
});

describe('the fixed text of the prompt', () => {
  const devRoot = new URL('../../../eval/dev/', import.meta.url);
  const template = buildPrompt('', '', []);

  it('names no solution or problem of the dev set', () => {
    const labels = readFileSync(new URL('labels.jsonl', devRoot), 'utf8').trim().split('\n');
    const ids = labels.map((line) => (JSON.parse(line) as { solution: string }).solution);
    const names = readdirSync(new URL('problems/', devRoot));
    for (const word of [...new Set([...ids, ...names])]) expect(template).not.toContain(word);
  });

  it('quotes no line of dev-set code', () => {
    const solutions = new URL('solutions/', devRoot);
    const lines = new Set<string>();
    for (const problem of readdirSync(solutions)) {
      for (const file of readdirSync(new URL(`${problem}/`, solutions))) {
        const text = readFileSync(new URL(`${problem}/${file}`, solutions), 'utf8');
        // Short lines (`}`, `using namespace std;`) are in every program; a long one is a quotation.
        for (const line of text.split('\n')) if (line.trim().length >= 25) lines.add(line.trim());
      }
    }
    expect(lines.size).toBeGreaterThan(100);
    for (const line of lines) expect(template).not.toContain(line);
  });
});
