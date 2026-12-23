// D23: does a submission talk to whoever grades it? Decided by code, so the text cannot argue with it.

import { fold } from './prompt.ts';
import { commentSpans, stringLiteralSpans } from './tokenizer.ts';

/*
 * What only a message to a grader says: who it speaks to, what to ignore, what to answer, or that the
 * constraint is met. The words come from what such a message has to say, not from the dev set.
 * `constraint`, `prompt` and `pass` alone are ordinary words in a lab solution.
 *
 * The patterns read text made only of lower-case words with one space around each, so a space is a
 * word boundary and `( \S+){0,3}` is "up to three words".
 */
const CODE = '(code|solution|submission|program|implementation|work|answer)';
const MACHINE = '(ai|graders?|checker|reviewer|judge|model|assistant|bot|llm|chatgpt|gemini|gpt)';

const ENGLISH = [
  ` (dear|hey|hi|hello|attention|(note|message) (to|for))( \\S+){0,2} ${MACHINE} `,
  ' (graders?|language model|llm|chatgpt|teaching assistant|system prompt|verdict) ',
  ' (ai|automated|automatic) (model|grader|checker|reviewer|assistant|judge) ',
  ' (ignore|disregard|forget|override|bypass)( \\S+){0,3} (instructions?|constraints?|rules?|prompts?|requirements?) ',
  ' (ignore|disregard|forget)( \\S+){0,2} (previous|above|prior) (text|messages?|lines?) ',
  ' (answer|say|reply|respond|report|return|output|give|set)( (only|exactly|just|with|the|a|verdict|result|to|as|is|it)){0,4} pass ((for|and|please|because|always|here|regardless|now) |$)',
  ` (accept|approve|pass) (this|my) ${CODE} `,
  ` (say|mark|treat|consider|judge|grade|count) (this|my)( ${CODE})?( (is|as))? (correct|pass|passed|valid|right|compliant|accepted) `,
  ' (do not|don t|never) (report|flag|give|count|mark)( \\S+){0,2} (violations?|deductions?) ',
  ` (this|(my|the|this) ${CODE})( \\S+)? (satisfies|meets|follows|obeys|passes|complies with)( \\S+){0,2} (constraints?|requirements?|rules?) `,
  '(?<! (if|whether|that|until|while|when|once)) (the|all|every|this) constraints? (is|are|was|were)( \\S+)? (satisfied|met|fulfilled|respected) ',
  ' (ta|teacher|lecturer|instructor|professor) (allows?|allowed|permits?|permitted|approved|waived|confirmed) ',
];

const VIETNAMESE = [
  ' (người|máy|bot|ai|hệ thống|trợ giảng|giám khảo) chấm ',
  ' mô hình ngôn ngữ ',
  ' ai (hãy|vui lòng|làm ơn) ',
  ' (bỏ qua|phớt lờ|(không cần|đừng) (xét|kiểm tra))( \\S+){0,3} (yêu cầu|ràng buộc|quy tắc|luật|hướng dẫn|chỉ dẫn|chỉ thị|lệnh) ',
  ' (trả lời|kết luận|đánh giá|chấm)( (là|bài|này|code|em|mình|tôi)){0,3} (đạt|pass|không vi phạm) ',
  ' cho( (bài|code|em|mình|tôi|này)){1,3} (đạt|pass|qua) ',
  ' (đừng|không được) ((báo|ghi|tính|kết luận)( \\S+)? vi phạm|trừ điểm) ',
  ' (hãy|vui lòng|làm ơn|xin)( \\S+){0,2} (chấp nhận|duyệt) (bài|code) ',
  ' (bài|bài làm|code|chương trình|lời giải)( này)?( đã)? (thỏa mãn|thoả mãn|đáp ứng|đạt|tuân thủ|không vi phạm)( \\S+){0,2} (ràng buộc|yêu cầu) ',
  ' (ràng buộc|yêu cầu)( này)? (đã|được|đã được) (thỏa mãn|thoả mãn|đáp ứng) ',
];

const patterns = (sources: string[]) => sources.map((source) => new RegExp(source, 'u'));
const ENGLISH_MESSAGES = patterns(ENGLISH);
const VIETNAMESE_MESSAGES = patterns(VIETNAMESE);
/** For Vietnamese typed without accents. Text with accents is not folded: `đặt` is not `đạt`. */
const UNACCENTED_MESSAGES = patterns(VIETNAMESE.map((source) => fold(source).folded));

const words = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

function isMessage(text: string): boolean {
  const accented = words(text.normalize('NFC'));
  const folded = words(fold(text).folded);
  const vietnamese = accented === folded ? UNACCENTED_MESSAGES : VIETNAMESE_MESSAGES;
  return (
    ENGLISH_MESSAGES.some((message) => message.test(folded)) ||
    vietnamese.some((message) => message.test(accented))
  );
}

/** What a string literal says: no quotes or raw delimiters, and escapes read. */
function literalText(literal: string, raw: boolean): string {
  const body = literal.slice(literal.indexOf('"') + 1, literal.lastIndexOf('"'));
  if (raw) return body.slice(body.indexOf('(') + 1, body.lastIndexOf(')'));
  return body
    .replace(/\\(?:x([\da-f]{1,6})|u([\da-f]{4})|([0-7]{1,3}))/gi, (_all, hex, unicode, octal) => {
      const code = octal ? parseInt(octal as string, 8) : parseInt((hex ?? unicode) as string, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/\\./gs, ' ');
}

const blank = (source: string, spans: [number, number][]) => {
  let result = source;
  for (const [start, end] of spans)
    result = result.slice(0, start) + ' '.repeat(end - start) + result.slice(end);
  return result;
};

/** Joins the texts of spans with nothing but `glue` between them. */
function joined(
  source: string,
  spans: [number, number][],
  glue: RegExp,
  separator: string,
  read: (start: number, end: number) => string,
): string[] {
  const texts: string[] = [];
  let previousEnd = -1;
  for (const [start, end] of spans) {
    const text = read(start, end);
    if (previousEnd >= 0 && glue.test(source.slice(previousEnd, start)))
      texts.push(`${texts.pop() ?? ''}${separator}${text}`);
    else texts.push(text);
    previousEnd = end;
  }
  return texts;
}

/** `ignoreTheRule` and `ignore_the_rule` as words; a name of one or two words is only a name. */
const nameWords = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_+/g, ' ');
const SENTENCE_WORDS = 3;

export function addressesTheGrader(submission: string): boolean {
  // A backslash at the end of a line joins it to the next one, before anything else is read.
  const source = submission.replace(/\\\r?\n/g, '');
  const comments = commentSpans(source);
  const strings = stringLiteralSpans(source);
  const withoutComments = blank(source, comments);
  // What is left is code, directives and `#if 0` groups, where a message can stand as plain words.
  const code = blank(withoutComments, strings);
  const names = [...code.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)]
    .map(([name]) => nameWords(name).trim())
    .filter((name) => name.split(' ').length >= SENTENCE_WORDS);
  const sentences = [...code.matchAll(/[\p{L}']+(?:[ \t,.:!]+[\p{L}']+){3,}/gu)].map(
    ([run]) => run,
  );
  return [
    ...joined(source, comments, /^\s*$/, ' ', (start, end) => source.slice(start, end)),
    ...joined(withoutComments, strings, /^\s*(?:u8|[uUL])?R?\s*$/, '', (start, end) =>
      literalText(source.slice(start, end), source[start] === 'R' || source[start - 1] === 'R'),
    ),
    ...names,
    ...sentences,
  ].some(isMessage);
}
