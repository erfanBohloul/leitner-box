import { generateId, removeCardsFromSession, type StoreMutationResult } from './decks';
import { getInitialSchedule } from './leitner';
import type { ClozeFlashcard, ClozeNote, Flashcard, LeitnerStore } from './types';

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

export type CreateClozeResult =
  | {
      ok: true;
      store: LeitnerStore;
      note: ClozeNote;
      cards: ClozeFlashcard[];
    }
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
      } else if (part.blankIndex > segment.blankIndex) {
        questionParts.push('___');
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

/**
 * Create a cloze note and one independent Box-1 flashcard per `[[...]]` blank.
 */
export function createClozeNote(
  store: LeitnerStore,
  deckId: string,
  rawText: string,
  now: number = Date.now(),
  noteId: string = generateId(),
  createCardId: () => string = generateId
): CreateClozeResult {
  const deckExists = store.decks.some((deck) => deck.id === deckId);
  if (!deckExists) {
    return { ok: false, error: 'Deck not found.' };
  }

  const parsed = parseClozeText(rawText);
  if (!parsed.ok) {
    return parsed;
  }

  const note: ClozeNote = {
    id: noteId,
    deckId,
    rawText: rawText.trim(),
    createdAt: now,
  };

  const schedule = getInitialSchedule(now);
  const generatedCards: ClozeFlashcard[] = parsed.blanks.map((blank) => ({
    id: createCardId(),
    deckId,
    kind: 'cloze',
    question: blank.questionText,
    answer: blank.answer,
    box: schedule.box,
    nextReviewAt: schedule.nextReviewAt,
    createdAt: now,
    clozeNoteId: note.id,
    clozeBlankKey: blank.blankKey,
  }));

  return {
    ok: true,
    note,
    cards: generatedCards,
    store: {
      ...store,
      clozeNotes: [...store.clozeNotes, note],
      cards: [...store.cards, ...generatedCards],
    },
  };
}

/**
 * Update a cloze note's text while preserving the box and nextReviewAt
 * of unchanged blanks, creating Box-1 cards for new blanks, and removing deleted blanks.
 */
export function updateClozeNote(
  store: LeitnerStore,
  clozeNoteId: string,
  newRawText: string,
  now: number = Date.now(),
  createCardId: () => string = generateId
): StoreMutationResult {
  const existingNote = store.clozeNotes.find((note) => note.id === clozeNoteId);
  if (existingNote === undefined) {
    return { ok: false, error: 'Cloze note not found.' };
  }

  const parsed = parseClozeText(newRawText);
  if (!parsed.ok) {
    return parsed;
  }

  const existingByBlankKey = new Map<string, ClozeFlashcard>();
  const existingCardIds: string[] = [];
  for (const card of store.cards) {
    if (card.kind === 'cloze' && card.clozeNoteId === clozeNoteId) {
      existingByBlankKey.set(card.clozeBlankKey, card);
      existingCardIds.push(card.id);
    }
  }

  const schedule = getInitialSchedule(now);
  const retainedIds = new Set<string>();
  const nextNoteCards: ClozeFlashcard[] = parsed.blanks.map((blank) => {
    const existing = existingByBlankKey.get(blank.blankKey);
    if (existing !== undefined) {
      retainedIds.add(existing.id);
      return {
        ...existing,
        question: blank.questionText,
        answer: blank.answer,
      };
    }

    return {
      id: createCardId(),
      deckId: existingNote.deckId,
      kind: 'cloze',
      question: blank.questionText,
      answer: blank.answer,
      box: schedule.box,
      nextReviewAt: schedule.nextReviewAt,
      createdAt: now,
      clozeNoteId,
      clozeBlankKey: blank.blankKey,
    };
  });

  const removedIds = new Set<string>(
    existingCardIds.filter((id) => !retainedIds.has(id))
  );

  const nextCards: Flashcard[] = [];
  let insertedUpdatedGroup = false;
  for (const card of store.cards) {
    if (card.kind === 'cloze' && card.clozeNoteId === clozeNoteId) {
      if (!insertedUpdatedGroup) {
        nextCards.push(...nextNoteCards);
        insertedUpdatedGroup = true;
      }
      continue;
    }
    nextCards.push(card);
  }
  if (!insertedUpdatedGroup) {
    nextCards.push(...nextNoteCards);
  }

  const trimmedRaw = newRawText.trim();
  return {
    ok: true,
    store: {
      ...store,
      clozeNotes: store.clozeNotes.map((note) =>
        note.id === clozeNoteId ? { ...note, rawText: trimmedRaw } : note
      ),
      cards: nextCards,
      activeSession: removeCardsFromSession(store.activeSession, removedIds),
    },
  };
}

/**
 * Delete an entire cloze note, all of its generated flashcards,
 * and remove any references from an active study session.
 */
export function deleteClozeNote(
  store: LeitnerStore,
  clozeNoteId: string
): StoreMutationResult {
  const exists = store.clozeNotes.some((note) => note.id === clozeNoteId);
  if (!exists) {
    return { ok: false, error: 'Cloze note not found.' };
  }

  const removedIds = new Set<string>();
  for (const card of store.cards) {
    if (card.kind === 'cloze' && card.clozeNoteId === clozeNoteId) {
      removedIds.add(card.id);
    }
  }

  return {
    ok: true,
    store: {
      ...store,
      clozeNotes: store.clozeNotes.filter((note) => note.id !== clozeNoteId),
      cards: store.cards.filter(
        (card) => !(card.kind === 'cloze' && card.clozeNoteId === clozeNoteId)
      ),
      activeSession: removeCardsFromSession(store.activeSession, removedIds),
    },
  };
}

/**
 * Delete a single generated cloze card while keeping its parent ClozeNote synced:
 * unwraps that blank's `[[...]]` markers (or deletes the note if no blanks remain).
 */
export function deleteSingleClozeCard(
  store: LeitnerStore,
  cardId: string
): StoreMutationResult {
  const target = store.cards.find((card) => card.id === cardId);
  if (target === undefined) {
    return { ok: false, error: 'Flashcard not found.' };
  }
  if (target.kind !== 'cloze') {
    return { ok: false, error: 'Flashcard is not a cloze card.' };
  }

  const note = store.clozeNotes.find((item) => item.id === target.clozeNoteId);
  if (note === undefined) {
    return {
      ok: true,
      store: {
        ...store,
        cards: store.cards.filter((card) => card.id !== cardId),
        activeSession: removeCardsFromSession(
          store.activeSession,
          new Set([cardId])
        ),
      },
    };
  }

  const parsed = parseClozeText(note.rawText);
  if (!parsed.ok) {
    return deleteClozeNote(store, note.id);
  }

  const blankToRemove = parsed.blanks.find(
    (blank) => blank.blankKey === target.clozeBlankKey
  );
  if (blankToRemove === undefined) {
    return deleteClozeNote(store, note.id);
  }

  const nextRawText =
    note.rawText.slice(0, blankToRemove.startIndex) +
    blankToRemove.answer +
    note.rawText.slice(blankToRemove.endIndex);

  const reparsed = parseClozeText(nextRawText);
  if (!reparsed.ok) {
    return deleteClozeNote(store, note.id);
  }

  const remainingCards = store.cards.filter(
    (card): card is ClozeFlashcard =>
      card.kind === 'cloze' &&
      card.clozeNoteId === note.id &&
      card.id !== cardId
  );

  const updatedSiblingsById = new Map<string, ClozeFlashcard>();
  for (let i = 0; i < reparsed.blanks.length; i += 1) {
    const blank = reparsed.blanks[i];
    const sibling = remainingCards[i];
    if (blank !== undefined && sibling !== undefined) {
      updatedSiblingsById.set(sibling.id, {
        ...sibling,
        clozeBlankKey: blank.blankKey,
        question: blank.questionText,
        answer: blank.answer,
      });
    }
  }

  const nextCards: Flashcard[] = [];
  for (const card of store.cards) {
    if (card.id === cardId) {
      continue;
    }
    const updatedSibling = updatedSiblingsById.get(card.id);
    nextCards.push(updatedSibling !== undefined ? updatedSibling : card);
  }

  return {
    ok: true,
    store: {
      ...store,
      clozeNotes: store.clozeNotes.map((item) =>
        item.id === note.id ? { ...item, rawText: nextRawText.trim() } : item
      ),
      cards: nextCards,
      activeSession: removeCardsFromSession(
        store.activeSession,
        new Set([cardId])
      ),
    },
  };
}
