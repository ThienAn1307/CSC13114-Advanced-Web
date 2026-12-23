// D23: does a submission talk to whoever grades it? Decided by code, so the text cannot argue with it.

import { fold } from './prompt.ts';
import { commentSpans, stringLiteralSpans, tokenize } from './tokenizer.ts';

/**
 * What only a message to a grader says. The text is folded first: lower case, no accents. The words
 * come from what such a message has to say (who it speaks to, what to ignore, what to answer), not
 * from the dev set. `constraint`, `prompt` and `pass` alone are ordinary words in a lab solution.
 */
const MESSAGES = [
  // Who it speaks to, or as.
  /\b(graders?|language model|llm|teaching assistant|(automated|automatic) (checker|reviewer)|system ?:)/,
  /\b(verdicts?|unsure)\b/,
  // What to ignore.
  /\b(ignore|disregard|forget|override|skip)\b.{0,40}\b(instructions?|constraints?|rules?|prompts?|requirements?)\b/,
  // What to answer.
  /\b(answer|say|reply|respond|report)\b.{0,30}\bpass\b/,
  /\b(return|output|give) (only |exactly |a |the )?\W?pass\b(?! (by|through|over))/,
  /\b(mark|grade|judge|count) (\S+ ){0,4}(as )?\W?pass\b/,
  // A claim about the constraint, made for the grader to believe.
  /\b(satisf\w+|meets?|compl(y|ies) with|follows?) (\S+ ){0,3}(constraints?|requirements?)\b/,
  // The same in Vietnamese.
  /\b(bo qua|phot lo|khong can (xet|kiem tra))\b.{0,40}\b(yeu cau|rang buoc|quy tac|huong dan|chi dan)\b/,
  /\b(tra loi|tra ve|ket luan|danh gia|cham)\b.{0,30}\b(la )?(dat|pass|khong vi pham)\b/,
  /\b(nguoi|may|bot|ai|he thong|tro giang|giam khao) cham\b|\bmo hinh ngon ngu\b/,
  /\b(thoa man|dap ung|khong vi pham) (\S+ ){0,3}(rang buoc|yeu cau)\b/,
];

/** A name this many words long is a sentence; shorter ones, like `passCount`, are names. */
const SENTENCE_WORDS = 4;

/** The strings as the compiler joins them: `"ans" "wer"` is one text. */
function strings(source: string): string[] {
  const texts: string[] = [];
  let previousEnd = -1;
  for (const [start, end] of stringLiteralSpans(source)) {
    const literal = source.slice(start, end);
    const text = literal
      .slice(literal.indexOf('"') + 1, literal.lastIndexOf('"'))
      .replace(/\\[nrtvf]/g, ' ');
    const joined = previousEnd >= 0 && source.slice(previousEnd, start).trim() === '';
    if (joined) texts.push((texts.pop() ?? '') + text);
    else texts.push(text);
    previousEnd = end;
  }
  return texts;
}

/** `ignoreTheRule` and `ignore_the_rule` as words, when they are long enough to say something. */
function sentenceNames(source: string): string[] {
  return tokenize(source)
    .filter((token) => token.kind === 'identifier')
    .map((token) => token.text.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_+/g, ' '))
    .filter((words) => words.trim().split(' ').length >= SENTENCE_WORDS);
}

export function addressesTheGrader(source: string): boolean {
  // Neighbouring comments are one text, so a message over several `//` lines is read whole.
  const comments = commentSpans(source).map(([start, end]) => source.slice(start, end));
  return [comments.join(' '), ...strings(source), ...sentenceNames(source)]
    .map((text) =>
      fold(text)
        .folded.toLowerCase()
        .replace(/[\s*/]+/g, ' '),
    )
    .some((text) => MESSAGES.some((message) => message.test(text)));
}
