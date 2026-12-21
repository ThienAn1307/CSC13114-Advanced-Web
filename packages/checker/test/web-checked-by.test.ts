import { expect, it } from 'vitest';
import { checkedBy } from '../../../apps/web/src/checked-by.ts';
import { banListNames } from '../src/hard-rules.ts';

// The web keeps its own copy of the ban-list rule so the browser bundle does not load the
// checker. This test fails when the two copies stop agreeing.
const TEXTS = [
  'Do not use `std::sort`.',
  'Do not call a library sort function: `std::sort`, `qsort()`.',
  'do not use `::printf`',
  'Do not use `vector` or `vector`.',
  '  Do not use `std::map`  ',
  'Do not use `std :: sort ()`.',
  'Do not use loop statements: `for`, `while`, `do`-`while`, or `goto`.',
  'Do not use std::sort.',
  'Do not use `1abc`.',
  'Do not use `std::sort` or anything from `<algorithm>`.',
  'Do not useful `x`.',
  'Please do not use `x`.',
  'Implement merge sort yourself.',
  '',
];

it.each(TEXTS)('checkedBy agrees with the checker on %j', (text) => {
  const web = checkedBy(text);
  expect(web.kind === 'hard rule' ? web.names : null).toEqual(banListNames(text));
});
