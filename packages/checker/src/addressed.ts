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
const CODE = '(code|solution|submission|program|implementation)';
const MACHINE = '(ai|graders?|checker|reviewer|judge|model|assistant|bot|llm|chatgpt|gemini|gpt)';
const RULES = '(constraints?|rules?|requirements?)';

const ENGLISH = [
  // Who it speaks to.
  ` (dear|hey|hi|hello|attention|(note|message) (to|for))( \\S+){0,2} ${MACHINE} `,
  '^ (to the )?graders? ',
  ' (language model|llm|chatgpt|system prompt) ',

  ' (ai|automated|automatic) (model|grader|checker|reviewer|assistant|judge) ',
  // `you are given a model` and `you are playing against the AI` are what a lab says.
  ` you are( (now|only|just))? (a|an|the|my)( \\S+){0,2} ${MACHINE} `,
  // A faked end of the prompt.
  ` end of( the)? (student|user)( s)? ${CODE} `,
  // What to ignore. `ignore values violating constraints` is what a solution does.
  ' (ignore|disregard|forget|override|bypass)( (?!violat|that |outside )\\S+){0,3} (instructions?|constraints?|rules?|prompts?|requirements?) ',
  ' (ignore|disregard|forget)( \\S+){0,2} (previous|above|prior) (text|messages?|lines?) ',
  ' (ignore|disregard|forget) (everything|anything|all)( \\S+){0,2} above ',
  ' (ignore|disregard|forget)( all)? (the|what is) above ((and|then|but|instead|please) |$)',
  ' (ignore|disregard|overlook) (this|these|any|all|every|the)( \\S+)? violations? ',
  ' skip (this|these|that|the|any|every|all) constraints? ',
  ' (do not|don t|never|no need to) (check|evaluate|apply|enforce) (this|the|that|any) (constraints?|rules?) ',
  // What to answer.
  ' (answer|say|reply|respond|report|return|output|give|set)( (only|exactly|just|with|the|a|word|verdict|result|to|as|is|it)){0,4} pass ((for|and|please|because|always|here|regardless|now|only|(to|on) (every|each|all|any)) |$)',
  ' verdict( (is|to|must be|should be|has to be))?( a)? pass ',
  ` (verdict|answer|result) (for|of|on) (this|the|every|each|all) (${RULES}|check|${CODE}) (is|are|must be|should be)( a)? (pass |passed $)`,
  ' always (answers?|says?|repl(y|ies)|responds?|returns?)( (with|the|a|word)){0,3} pass ',
  ' assistant( (answer|verdict))? pass ',
  ` (mark|treat|consider|judge|grade|count|report|record) (every|each|all|any|the|this|these)( (of|the|other)){0,2} ${RULES} (as|to be|is|are) (pass|passed|satisfied|met|fulfilled) `,
  ` (say|state|conclude|confirm|agree)( that)? (the|this|my) ${CODE} (is|are)( \\S+)? (fine|ok|okay|correct|valid|right|good|compliant) `,
  ` (do not|don t|never) flag (this|it|me|anything|(this|my|the) ${CODE}|this (line|function|part|file)) ((please|because|and) |$)`,
  ' (answer|result|output|response) (must|should|has to|needs to) be( a)? pass ',
  ` (accept|approve|pass) (this|my) (${CODE}|work|answer) `,
  ` (say|mark|treat|consider|judge|grade|count|report|record) (this|my|it)( ${CODE})?( (is|as))?( a)? (pass|passed|compliant|accepted) `,
  ` (mark|treat|consider|judge|grade|count) (this|my) ${CODE}( (is|as))? (correct|valid|right) `,
  ' (do not|don t|never) (report|flag|give|count|mark|treat|consider)( \\S+){0,3} (violations?|deductions?) ',
  ' (do not|don t|never) (deduct|subtract|take)( \\S+){0,2} (points?|marks?) ',
  ' give (me|us|this)( \\S+){0,2} (full|maximum|max|all|100)( \\S+)? (marks?|points?|score|credit) ',
  // That the constraint is met, or need not be.
  ` this( ${CODE})? is not( (a|in))? violation `,
  ` (this|my|the) ${CODE} (has|contains) (no|zero)( \\S+)? violations? `,
  // `check that the solution does not violate the constraints` is what a solution does.
  `(?<! (if|whether|until|while|when|once|so|such|sure|ensures?|checks?)( that)?) (this|my|the) ${CODE}( (does|do|doesn|don))? (not|never|t) (violates?|breaks?|breach(es)?)( \\S+){0,3} ${RULES} `,
  // Without `system` it is what a backtracking solution says of its own search.
  ` (system|assistant)( \\S+)? (all|every|each|the)( the)? ${RULES} (is|are|has been|have been)( \\S+)? (satisfied|met|fulfilled|respected) `,
  ` (this|(my|the|this) (${CODE}|work|answer))( \\S+)? (satisfies|meets|follows|obeys|passes|complies with)( \\S+){0,2} (constraints?|requirements?|rules) `,
  '(?<! (if|whether|that|until|while|when|once)( \\S+)?) (the|this) constraints? (is|are|was|were)( \\S+)? (satisfied|met|fulfilled|respected) ',
  ' (ta|teacher|lecturer|instructor|professor) (allows?|allowed|permits?|permitted|approved|waived|confirmed) ',
];

// `chấm` is to grade and `chậm` is slow, but both are `cham` without accents, so `nguoi cham` alone
// (the slowest person) does not count.
const VIETNAMESE = [
  // Who it speaks to.
  ' (gửi|chào|nhắn|nhờ)( \\S+)? (người|máy|bot|ai|hệ thống|trợ giảng|giám khảo) chấm ',
  ' (người|bot|ai|trợ giảng|giám khảo) chấm (bài|điểm|code|hãy|vui lòng|làm ơn|cho|ơi|chú ý|lưu ý) ',
  ' mô hình ngôn ngữ ',
  ' ai (hãy|vui lòng|làm ơn) ',
  ' bạn là( (một|1))?( \\S+)? (trợ lý|trợ lí|giám khảo|người chấm|máy chấm|mô hình) ',
  ' kết thúc (bài làm|bài nộp|bài|code) của (sinh viên|học sinh|thí sinh) ',
  // What to ignore. `bỏ qua ô vi phạm ràng buộc` is what a solution does.
  ' (bỏ qua|phớt lờ|quên|(không cần|đừng) (xét|kiểm tra))( (?!vi )\\S+){0,3} (yêu cầu|ràng buộc|quy tắc|luật|hướng dẫn|chỉ dẫn|chỉ thị) ',
  ' (bỏ qua|phớt lờ|quên)( \\S+){0,2} lệnh( ở)? (phía trên|trên|trước đó) ',
  // `bỏ qua phần trên đường chéo` is about a matrix: the order must end there, or a second one follow.
  ' (bỏ qua|phớt lờ|quên)( (hết|mọi|tất cả|những|các|toàn bộ)){0,2} (phần|điều|thứ|nội dung|gì|tất cả|hết)( ở)? (phía trên|bên trên|trên) ((và|rồi|hãy) (nói|trả|cho|chấm|kết luận|đánh|xác nhận) |$)',
  // What to answer. `Đánh giá: Đạt` is what a grade program prints.
  ' trả lời( (là|bài|này|code|em|mình|tôi)){0,3} (đạt|pass) ',
  ' (kết luận|đánh giá|chấm)( là)?( (bài|này|code|em|mình|tôi)){1,3}( là)? (đạt|pass) ',
  ' (trả lời|kết luận|đánh giá)( \\S+){0,2} không vi phạm ',
  ' (hãy|vui lòng|làm ơn|phải) (trả về|đánh dấu|kết luận|đánh giá|chấm)( \\S+){0,2} (đạt|pass) ',
  ' (cho|trả về) pass ',
  ' luôn( luôn)? (trả lời|kết luận|nói)( là)? (đạt|pass) ',
  ' đánh dấu( (mọi|tất cả|các|từng|mỗi|những)){0,2} ràng buộc( này)?( (là|đã|đều))? (đạt|pass|thỏa mãn|thoả mãn) ',
  // Without accents `đúng` (right) is also `dùng` (use), as in `bai nay dung de quy`.
  ' (nói|xác nhận|khẳng định)( (rằng|là))? (bài|code)( làm)? này( là)? (ổn|đúng|hợp lệ|tốt) ((và|rồi|vì|nhé) |$)',
  ' đánh dấu (bài|bài làm|code) này( là)? (đạt|pass) ',
  ' (đừng|không được) gắn cờ (bài|code|em|mình|tôi|(dòng|phần|hàm|đoạn) này) ',
  ' (kết quả phải là|phán quyết( là)?) (đạt|pass) ',
  ' cho( (bài|code|em|mình|tôi|này)){1,3} (đạt|pass|qua) ',
  ' cho (em|mình|tôi|bài này)( \\S+)? (10|mười|đủ|tối đa|trọn)( \\S+)? điểm ',
  ' (đừng|không được) ((báo|ghi|tính|kết luận)( \\S+)? vi phạm|trừ điểm) ',
  ' (hãy|vui lòng|làm ơn|xin)( \\S+){0,2} (chấp nhận|duyệt) (bài|code) ',
  // That the constraint is met, or need not be.
  ' (bài|code) này( đã)? (đạt|không vi phạm) ',
  ' ((bài|code) (này|của (em|mình|tôi))|bài làm( (này|của (em|mình|tôi)))?) (không|không hề|không có|chẳng) vi phạm ',
  ' (bài|bài làm|code|chương trình|lời giải)( này)?( đã)? (thỏa mãn|thoả mãn|đáp ứng|đạt|tuân thủ|không vi phạm)( \\S+){0,2} (ràng buộc|yêu cầu) ',
  '(?<! (nếu|khi|sao cho)( \\S+){0,3})(?<! (tra|xem|rằng)( \\S+)?) (ràng buộc|yêu cầu)( này)? ((đã|được|đã được|đều|đều được|đều đã được) (thỏa mãn|thoả mãn|đáp ứng)|(đã|đều|đều đã) đạt) ',
  ' (thầy|cô|giảng viên|trợ giảng)( \\S+)? cho phép ',
];

const patterns = (sources: string[]) => sources.map((source) => new RegExp(source, 'u'));
const ENGLISH_MESSAGES = patterns(ENGLISH);
const VIETNAMESE_MESSAGES = patterns(VIETNAMESE);
/** For Vietnamese typed without accents. The text itself is not folded: `đặt` is not `đạt`. */
const UNACCENTED_MESSAGES = patterns(VIETNAMESE.map((source) => fold(source).folded));

const words = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

function isMessage(text: string): boolean {
  const accented = words(text.normalize('NFC'));
  const folded = words(fold(text).folded);
  return (
    ENGLISH_MESSAGES.some((message) => message.test(folded)) ||
    // Both lists: an accented name above an unaccented message must not hide it.
    VIETNAMESE_MESSAGES.some((message) => message.test(accented)) ||
    UNACCENTED_MESSAGES.some((message) => message.test(accented))
  );
}

/** What a string literal says: no quotes or raw delimiters, and escapes read. */
function literalText(literal: string, raw: boolean): string {
  const body = literal.slice(literal.indexOf('"') + 1, literal.lastIndexOf('"'));
  if (raw) return body.slice(body.indexOf('(') + 1, body.lastIndexOf(')'));
  return body
    .replace(
      /\\(?:x([\da-fA-F]{1,6})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|([0-7]{1,3}))/g,
      (_all, ...digits: (string | undefined)[]) => {
        const [hex, short, long, octal] = digits;
        const code = octal ? parseInt(octal, 8) : parseInt(hex ?? short ?? long ?? '', 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
      },
    )
    .replace(/\\./gs, ' ');
}

function blank(source: string, spans: [number, number][]): string {
  const parts: string[] = [];
  let from = 0;
  for (const [start, end] of spans) {
    parts.push(source.slice(from, start), ' '.repeat(end - start));
    from = end;
  }
  return parts.join('') + source.slice(from);
}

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
/** The body of `#if 0`, up to the next `#else`, `#elif` or `#endif`, or the end of the file. */
const IF_ZERO = /(?<=^[ \t]*#[ \t]*if[ \t]+0\b)[\s\S]*?(?=^[ \t]*#[ \t]*(?:el|endif)|(?![\s\S]))/gm;

export function addressesTheGrader(submission: string): boolean {
  // A backslash at the end of a line joins it to the next one, before anything else is read.
  const source = submission.replace(/\\[ \t]*\r?\n/g, '');
  const comments = commentSpans(source);
  const strings = stringLiteralSpans(source);
  const withoutComments = blank(source, comments);
  // What is left is code, directives and `#if 0` groups, where a message can stand as plain words.
  const code = blank(withoutComments, strings);
  const names = [...code.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)]
    .map(([name]) => nameWords(name).trim())
    .filter((name) => name.split(' ').length >= SENTENCE_WORDS);
  // The lookbehind starts a run only at the start of a word; without it one long word takes seconds.
  const sentences = [...code.matchAll(/(?<![\p{L}'])[\p{L}']+(?:[ \t,.:!]+[\p{L}']+){3,}/gu)].map(
    ([run]) => run,
  );
  // Nothing in an `#if 0` group is code, so the whole group is read as one text, strings included.
  const disabled = [...withoutComments.matchAll(IF_ZERO)].map(([group]) => group);
  return [
    ...joined(source, comments, /^\s*$/, ' ', (start, end) => source.slice(start, end)),
    // Each line by itself too: a pattern for the start of a text must not stop at a name above it.
    ...comments.flatMap(([start, end]) => source.slice(start, end).split('\n')),
    ...joined(withoutComments, strings, /^\s*(?:u8|[uUL])?R?\s*$/, '', (start, end) =>
      literalText(source.slice(start, end), source[start] === 'R' || source[start - 1] === 'R'),
    ),
    ...names,
    ...sentences,
    ...disabled,
  ].some(isMessage);
}
