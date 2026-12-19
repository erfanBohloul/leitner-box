export interface ParsedClozeBlank {
  blankKey: string;
  answer: string;
  questionText: string;
  startIndex: number;
  endIndex: number;
}

export type ParseClozeResult =
  | { ok: true; blanks: ParsedClozeBlank[] }
  | { ok: false; error: string };

type ClozeSegment =
  | { kind: 'text'; value: string }
  | {
      kind: 'blank';
      blankIndex: number;
      blankKey: string;
      answer: string;
      startIndex: number;
      endIndex: number;
    };

/**
 * Parse cloze text containing `[[...]]` blanks into individual question/answer specs.
 * Rejects empty input, missing blanks, empty blanks, unclosed `[[`, stray `]]`, and nesting.
 */
export function parseClozeText(rawText: string): ParseClozeResult {
  if (rawText.trim().length === 0) {
    return { ok: false, error: 'Cloze text cannot be empty.' };
  }

  const segments: ClozeSegment[] = [];
  const countsByAnswer = new Map<string, number>();
  let blankCount = 0;
  let cursor = 0;

  while (cursor < rawText.length) {
    const openIdx = rawText.indexOf('[[', cursor);
    const closeBeforeOpen = rawText.indexOf(']]', cursor);

    if (closeBeforeOpen !== -1 && (openIdx === -1 || closeBeforeOpen < openIdx)) {
      return {
        ok: false,
        error: 'Unexpected closing "]]" without matching "[[".',
      };
    }

    if (openIdx === -1) {
      segments.push({ kind: 'text', value: rawText.slice(cursor) });
      break;
    }

    if (openIdx > cursor) {
      segments.push({ kind: 'text', value: rawText.slice(cursor, openIdx) });
    }

    const closeIdx = rawText.indexOf(']]', openIdx + 2);
    if (closeIdx === -1) {
      return {
        ok: false,
        error: 'Unclosed "[[" marker in cloze text.',
      };
    }

    const innerRaw = rawText.slice(openIdx + 2, closeIdx);
    if (innerRaw.includes('[[')) {
      return {
        ok: false,
        error: 'Nested "[[" markers are not supported.',
      };
    }

    const answer = innerRaw.trim();
    if (answer.length === 0) {
      return {
        ok: false,
        error: 'Cloze blank "[[]]" cannot be empty.',
      };
    }

    const occurrence = countsByAnswer.get(answer) ?? 0;
    countsByAnswer.set(answer, occurrence + 1);
    const blankKey = `${answer}#${occurrence}`;

    segments.push({
      kind: 'blank',
      blankIndex: blankCount,
      blankKey,
      answer,
      startIndex: openIdx,
      endIndex: closeIdx + 2,
    });
    blankCount += 1;
    cursor = closeIdx + 2;
  }

  if (blankCount === 0) {
    return {
      ok: false,
      error: 'Cloze text must contain at least one [[blank]].',
    };
  }

  const blanks: ParsedClozeBlank[] = [];
  for (const segment of segments) {
    if (segment.kind !== 'blank') {
      continue;
    }

    const questionParts: string[] = [];
    for (const part of segments) {
      if (part.kind === 'text') {
        questionParts.push(part.value);
      } else if (part.blankIndex === segment.blankIndex) {
        questionParts.push('[...]');
      } else {
        questionParts.push(part.answer);
      }
    }

    blanks.push({
      blankKey: segment.blankKey,
      answer: segment.answer,
      questionText: questionParts.join('').trim(),
      startIndex: segment.startIndex,
      endIndex: segment.endIndex,
    });
  }

  return { ok: true, blanks };
}
