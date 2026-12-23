// D9: a pull request that changes or removes a line of an older test must say so in a commit:
//
//   Test-edit: <path>: <why the test was wrong or the behaviour changed>
//
// AGENTS.md forbids editing a test to make a check pass; this makes such an edit visible to the
// reviewer. New files and added lines need nothing, unless an added line skips a test. A changed
// import line does need it, and a moved test counts as removed.
// Usage: node .github/edited-tests.mjs <base>. A base git cannot read throws, so CI is red.
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';

// `tests/` and the sandbox folder also hold helpers with assertions; `eval/**/tests/` is data.
const TEST_FILE = /\.test\.[cm]?[jt]sx?$|(^|\/)test\/|^tests\/|^packages\/judge\/sandbox\//;
const SKIP = /^\+.*\.(skip|only|todo|fails|skipIf|runIf)\b/m;
const base = process.argv[2] ?? 'origin/main';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 26 });

const skips = (path) =>
  SKIP.test(git('diff', '--unified=0', '--diff-filter=M', `${base}...HEAD`, '--', path));

// Three dots: only what this branch changed, not what main changed meanwhile.
const edited = git('diff', '--numstat', '--no-renames', '-z', `${base}...HEAD`)
  .split('\0')
  .filter(Boolean)
  .map((line) => line.split('\t'))
  // A binary file has `-` for both counts; it counts as edited.
  .filter(([, removed, path]) => TEST_FILE.test(path) && (removed !== '0' || skips(path)))
  .map(([, , path]) => path);

const declared = new Map(
  [...git('log', '--format=%B', `${base}..HEAD`).matchAll(/^Test-edit: (\S+): *([^\s<].*)$/gm)].map(
    ([, path, reason]) => [path, reason],
  ),
);

for (const path of edited) {
  if (declared.has(path)) {
    console.log(`${path}: edited, because ${declared.get(path)}`);
  } else {
    console.error(
      `${path}: an older test is changed or removed. Fix the code instead, or say why in a commit message:\nTest-edit: ${path}: <reason>`,
    );
    process.exitCode = 1;
  }
}
if (edited.length === 0) console.log('No older test is changed or removed.');
