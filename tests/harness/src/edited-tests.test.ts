import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// D9: a pull request that changes an older test says so in a commit, or CI is red.
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const script = join(repoRoot, '.github', 'edited-tests.mjs');
const TEST = 'apps/web/src/form.test.tsx';

let repo: string;
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const commit = (message: string) => {
  git('add', '--all');
  git('commit', '--quiet', '--message', message);
};
const run = (base = 'main') => {
  const result = spawnSync(process.execPath, [script, base], { cwd: repo, encoding: 'utf8' });
  return { status: result.status, output: result.stdout + result.stderr };
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'edited-tests-'));
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  write(TEST, 'expect(a).toBe(1);\nexpect(b).toBe(2);\n');
  write('apps/api/test/fake.ts', 'export const fake = 1;\n');
  write('apps/web/src/form.tsx', 'export const a = 1;\n');
  write('tests/contract/src/helpers.ts', 'expect(res.status).toBe(status);\n');
  write('packages/judge/sandbox/helper.mjs', 'export const limit = 1;\n');
  write('eval/own/problems/p1/tests/1.in', '1\n');
  commit('first');
  git('switch', '--quiet', '--create', 'change');
}, 30_000);
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('edited-tests.mjs', { timeout: 30_000 }, () => {
  it.each([
    ['changes an assertion', () => write(TEST, 'expect(a).toBe(9);\nexpect(b).toBe(2);\n'), TEST],
    ['removes an assertion', () => write(TEST, 'expect(a).toBe(1);\n'), TEST],
    ['deletes a test file', () => rmSync(join(repo, TEST)), TEST],
    ['moves a test file', () => git('mv', TEST, 'apps/web/src/other.test.tsx'), TEST],
    [
      'changes a helper in a test folder',
      () => write('apps/api/test/fake.ts', 'export const fake = 2;\n'),
      'apps/api/test/fake.ts',
    ],
    [
      'weakens an assertion the contract tests share',
      () => write('tests/contract/src/helpers.ts', '\n'),
      'tests/contract/src/helpers.ts',
    ],
    [
      'changes a helper of the sandbox attacks',
      () => write('packages/judge/sandbox/helper.mjs', 'export const limit = 2;\n'),
      'packages/judge/sandbox/helper.mjs',
    ],
    [
      'only adds a skip',
      () => write(TEST, 'it.skip("all", () => {\nexpect(a).toBe(1);\nexpect(b).toBe(2);\n});\n'),
      TEST,
    ],
  ])('is red and names the file when a commit %s and does not say so', (_what, edit, file) => {
    edit();
    commit('feat: something');
    const { status, output } = run();
    expect(status).toBe(1);
    expect(output).toContain(file);
    expect(output).toContain('Test-edit: ');
  });

  it('is green when a commit says which test and why', () => {
    write(TEST, 'expect(a).toBe(9);\nexpect(b).toBe(2);\n');
    commit(`test: the new limit\n\nTest-edit: ${TEST}: the limit is 9 since D28\n`);
    expect(run()).toMatchObject({ status: 0 });
  });

  it.each([
    ['another file', 'Test-edit: apps/web/src/other.test.tsx: a reason'],
    ['no reason', `Test-edit: ${TEST}:`],
    ["the script's own placeholder", `Test-edit: ${TEST}: <reason>`],
  ])('is red when the line names %s', (_what, line) => {
    write(TEST, 'expect(a).toBe(9);\nexpect(b).toBe(2);\n');
    commit(`test: the new limit\n\n${line}\n`);
    expect(run()).toMatchObject({ status: 1 });
  });

  it.each([
    [
      'adds a case to an older test',
      () => write(TEST, 'expect(a).toBe(1);\nexpect(b).toBe(2);\nexpect(c).toBe(3);\n'),
    ],
    ['adds a test file', () => write('apps/web/src/new.test.tsx', 'expect(1).toBe(1);\n')],
    ['changes test data of the eval set', () => write('eval/own/problems/p1/tests/1.in', '2\n')],
    ['changes code only', () => write('apps/web/src/form.tsx', 'export const a = 2;\n')],
  ])('is green when a commit %s', (_what, edit) => {
    edit();
    commit('feat: something');
    expect(run()).toMatchObject({ status: 0 });
  });

  it('does not blame the branch for a test changed on main meanwhile', () => {
    write('apps/web/src/form.tsx', 'export const a = 2;\n');
    commit('feat: something');
    git('switch', '--quiet', 'main');
    write(TEST, 'expect(a).toBe(1);\n');
    commit('test: on main');
    git('switch', '--quiet', 'change');
    expect(run()).toMatchObject({ status: 0 });
  });

  it('is red, not green, when the base cannot be read', () => {
    expect(run('no-such-branch').status).not.toBe(0);
  });
});

describe('the gate around it', () => {
  const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

  it('runs in the required job, with the history it needs', () => {
    const gates = read('.github/workflows/ci.yml').split(/^ {2}sandbox:/m)[0];
    expect(gates).toContain('node .github/edited-tests.mjs "origin/$BASE_REF"');
    expect(gates).toContain('fetch-depth: 0');
  });

  it('every test file and the helpers of the tests have an owner', () => {
    const owners = read('.github/CODEOWNERS');
    for (const pattern of ['**/*.test.tsx', '/tests/', '/packages/judge/sandbox/'])
      expect(owners).toContain(`\n${pattern} `);
  });
});
