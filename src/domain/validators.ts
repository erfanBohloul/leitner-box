import type {
  ClozeNote,
  Deck,
  Flashcard,
  LeitnerBoxNumber,
} from './types';

/** Narrow an unknown value to a plain non-array object record. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrow an unknown value to a string with non-whitespace characters. */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Narrow an unknown value to a finite number. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Narrow an unknown value to a non-negative integer. */
export function isNonNegativeInt(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** Narrow an unknown value to a valid Leitner box integer (1..5). */
export function isLeitnerBoxNumber(value: unknown): value is LeitnerBoxNumber {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

/** Validate and normalize a Deck record from unknown parsed JSON. */
export function parseDeck(value: unknown): Deck | null {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = value['id'];
  const name = value['name'];
  const createdAt = value['createdAt'];

  if (!isNonEmptyString(id) || !isNonEmptyString(name) || !isFiniteNumber(createdAt)) {
    return null;
  }
  return { id, name: name.trim(), createdAt };
}

/** Validate a ClozeNote record against known deck IDs. */
export function parseClozeNote(
  value: unknown,
  validDeckIds: ReadonlySet<string>
): ClozeNote | null {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = value['id'];
  const deckId = value['deckId'];
  const rawText = value['rawText'];
  const createdAt = value['createdAt'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !isNonEmptyString(rawText) ||
    !isFiniteNumber(createdAt)
  ) {
    return null;
  }
  return { id, deckId, rawText, createdAt };
}

/** Validate a Standard or Cloze Flashcard record against known deck and cloze note IDs. */
export function parseFlashcard(
  value: unknown,
  validDeckIds: ReadonlySet<string>,
  validClozeNoteIds: ReadonlySet<string>
): Flashcard | null {
  if (!isPlainObject(value)) {
    return null;
  }

  const id = value['id'];
  const deckId = value['deckId'];
  const kind = value['kind'];
  const question = value['question'];
  const answer = value['answer'];
  const box = value['box'];
  const nextReviewAt = value['nextReviewAt'];
  const createdAt = value['createdAt'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !isNonEmptyString(question) ||
    !isNonEmptyString(answer) ||
    !isLeitnerBoxNumber(box) ||
    !isFiniteNumber(nextReviewAt) ||
    !isFiniteNumber(createdAt)
  ) {
    return null;
  }

  if (kind === 'standard') {
    return {
      id,
      deckId,
      kind: 'standard',
      question,
      answer,
      box,
      nextReviewAt,
      createdAt,
    };
  }

  if (kind === 'cloze') {
    const clozeNoteId = value['clozeNoteId'];
    const clozeBlankKey = value['clozeBlankKey'];
    if (
      !isNonEmptyString(clozeNoteId) ||
      !validClozeNoteIds.has(clozeNoteId) ||
      !isNonEmptyString(clozeBlankKey)
    ) {
      return null;
    }
    return {
      id,
      deckId,
      kind: 'cloze',
      question,
      answer,
      box,
      nextReviewAt,
      createdAt,
      clozeNoteId,
      clozeBlankKey,
    };
  }

  return null;
}
