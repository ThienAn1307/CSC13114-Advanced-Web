import { checkedBy } from './checked-by.js';

/** One line under a constraint: which part of the checker decides it. */
export function ConstraintKind({ text }: { text: string }) {
  const result = checkedBy(text);
  return (
    <small>
      {result.kind === 'hard rule'
        ? `Checked by: hard rule (bans ${result.names.join(', ')})`
        : 'Checked by: model'}
    </small>
  );
}
