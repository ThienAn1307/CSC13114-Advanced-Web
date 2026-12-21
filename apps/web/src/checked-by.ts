// A copy of the ban-list rule in packages/checker/src/hard-rules.ts (BAN_LIST_START, QUALIFIED_NAME,
// banListNames), kept here so the browser bundle does not load the checker.
// packages/checker/test/web-checked-by.test.ts fails when the two copies stop agreeing.

export type CheckedBy = { kind: 'hard rule'; names: string[] } | { kind: 'model' };

const BAN_LIST_START = /^do not (use|call)\b/i;
const QUALIFIED_NAME = /^(::)?[A-Za-z_]\w*(::[A-Za-z_]\w*)*$/;

/** Who decides a constraint: a hard rule for a ban list with valid names, otherwise the model. */
export function checkedBy(constraintText: string): CheckedBy {
  if (!BAN_LIST_START.test(constraintText.trim())) return { kind: 'model' };
  const names: string[] = [];
  for (const match of constraintText.matchAll(/`([^`]*)`/g)) {
    const name = (match[1] ?? '').replace(/\s+/g, '').replace(/\(\)$/, '');
    if (!QUALIFIED_NAME.test(name)) return { kind: 'model' };
    const bare = name.replace(/^::/, '');
    if (!names.includes(bare)) names.push(bare);
  }
  return names.length > 0 ? { kind: 'hard rule', names } : { kind: 'model' };
}
