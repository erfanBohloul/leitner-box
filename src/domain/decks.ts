import { getInitialSchedule, isCardDue } from './leitner';
import type {
  Deck,
  Flashcard,
  LeitnerStore,
  StandardFlashcard,
  StudySession,
} from './types';

export type StoreMutationResult =
  | { ok: true; store: LeitnerStore }
  | { ok: false; error: string };

export type CreateDeckResult =
  | { ok: true; store: LeitnerStore; deck: Deck }
  | { ok: false; error: string };

export type CreateCardResult =
  | { ok: true; store: LeitnerStore; card: StandardFlashcard }
  | { ok: false; error: string };

export interface DeckStats {
  totalCards: number;
  dueCards: number;
}

/** Generate a unique identifier for client-side entities. */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function validateDeckName(
  name: string,
  decks: readonly Deck[],
  excludeDeckId?: string
): { ok: true; trimmed: string } | { ok: false; error: string } {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Deck name cannot be empty.' };
  }

  const normalized = trimmed.toLowerCase();
  const hasDuplicate = decks.some(
    (deck) =>
      deck.id !== excludeDeckId && deck.name.trim().toLowerCase() === normalized
  );
  if (hasDuplicate) {
    return { ok: false, error: 'A deck with this name already exists.' };
  }

  return { ok: true, trimmed };
}

function validateCardFields(
  question: string,
  answer: string
): { ok: true; question: string; answer: string } | { ok: false; error: string } {
  const trimmedQuestion = question.trim();
  if (trimmedQuestion.length === 0) {
    return { ok: false, error: 'Question cannot be empty.' };
  }

  const trimmedAnswer = answer.trim();
  if (trimmedAnswer.length === 0) {
    return { ok: false, error: 'Answer cannot be empty.' };
  }

  return {
    ok: true,
    question: trimmedQuestion,
    answer: trimmedAnswer,
  };
}

/** Remove a set of deleted card IDs from an active study session while preserving currentIndex. */
export function removeCardsFromSession(
  session: StudySession | null,
  removedCardIds: ReadonlySet<string>
): StudySession | null {
  if (session === null || removedCardIds.size === 0) {
    return session;
  }

  let hasRemoved = false;
  let keptBeforeCurrent = 0;
  const nextCardIds: string[] = [];

  for (let i = 0; i < session.cardIds.length; i += 1) {
    const id = session.cardIds[i];
    if (id === undefined) {
      continue;
    }
    if (removedCardIds.has(id)) {
      hasRemoved = true;
      continue;
    }
    if (i < session.currentIndex) {
      keptBeforeCurrent += 1;
    }
    nextCardIds.push(id);
  }

  if (!hasRemoved) {
    return session;
  }
  if (nextCardIds.length === 0 || keptBeforeCurrent >= nextCardIds.length) {
    return null;
  }

  return {
    ...session,
    cardIds: nextCardIds,
    currentIndex: keptBeforeCurrent,
  };
}

function removeCardFromSession(
  session: StudySession | null,
  cardId: string
): StudySession | null {
  return removeCardsFromSession(session, new Set([cardId]));
}

/** Create a new deck with a unique, non-empty name. */
export function createDeck(
  store: LeitnerStore,
  name: string,
  now: number = Date.now(),
  id: string = generateId()
): CreateDeckResult {
  const validation = validateDeckName(name, store.decks);
  if (!validation.ok) {
    return validation;
  }

  const deck: Deck = {
    id,
    name: validation.trimmed,
    createdAt: now,
  };

  return {
    ok: true,
    deck,
    store: {
      ...store,
      decks: [...store.decks, deck],
    },
  };
}

/** Rename an existing deck while preserving its ID and cards. */
export function renameDeck(
  store: LeitnerStore,
  deckId: string,
  newName: string
): StoreMutationResult {
  const exists = store.decks.some((deck) => deck.id === deckId);
  if (!exists) {
    return { ok: false, error: 'Deck not found.' };
  }

  const validation = validateDeckName(newName, store.decks, deckId);
  if (!validation.ok) {
    return validation;
  }

  return {
    ok: true,
    store: {
      ...store,
      decks: store.decks.map((deck) =>
        deck.id === deckId ? { ...deck, name: validation.trimmed } : deck
      ),
    },
  };
}

/**
 * Delete a deck and cascade-remove all of its cards, cloze notes,
 * and any unfinished study session belonging to that deck.
 */
export function deleteDeck(
  store: LeitnerStore,
  deckId: string
): StoreMutationResult {
  const exists = store.decks.some((deck) => deck.id === deckId);
  if (!exists) {
    return { ok: false, error: 'Deck not found.' };
  }

  const nextSession =
    store.activeSession !== null && store.activeSession.deckId === deckId
      ? null
      : store.activeSession;

  return {
    ok: true,
    store: {
      ...store,
      decks: store.decks.filter((deck) => deck.id !== deckId),
      cards: store.cards.filter((card) => card.deckId !== deckId),
      clozeNotes: store.clozeNotes.filter((note) => note.deckId !== deckId),
      activeSession: nextSession,
    },
  };
}

/** Count total cards and currently due cards belonging to a deck. */
export function getDeckStats(
  cards: readonly Flashcard[],
  deckId: string,
  now: number
): DeckStats {
  let totalCards = 0;
  let dueCards = 0;

  for (const card of cards) {
    if (card.deckId !== deckId) {
      continue;
    }
    totalCards += 1;
    if (isCardDue(card, now)) {
      dueCards += 1;
    }
  }

  return { totalCards, dueCards };
}

/** Create a standard flashcard inside a deck, starting in Box 1 and immediately due. */
export function createStandardCard(
  store: LeitnerStore,
  deckId: string,
  question: string,
  answer: string,
  now: number = Date.now(),
  id: string = generateId()
): CreateCardResult {
  const deckExists = store.decks.some((deck) => deck.id === deckId);
  if (!deckExists) {
    return { ok: false, error: 'Deck not found.' };
  }

  const validation = validateCardFields(question, answer);
  if (!validation.ok) {
    return validation;
  }

  const schedule = getInitialSchedule(now);
  const card: StandardFlashcard = {
    id,
    deckId,
    kind: 'standard',
    question: validation.question,
    answer: validation.answer,
    box: schedule.box,
    nextReviewAt: schedule.nextReviewAt,
    createdAt: now,
  };

  return {
    ok: true,
    card,
    store: {
      ...store,
      cards: [...store.cards, card],
    },
  };
}

/** Edit a standard flashcard's question and answer without resetting its box or review schedule. */
export function updateStandardCard(
  store: LeitnerStore,
  cardId: string,
  question: string,
  answer: string
): StoreMutationResult {
  const target = store.cards.find((card) => card.id === cardId);
  if (!target) {
    return { ok: false, error: 'Flashcard not found.' };
  }
  if (target.kind !== 'standard') {
    return {
      ok: false,
      error: 'Cloze flashcards must be edited through their cloze note.',
    };
  }

  const validation = validateCardFields(question, answer);
  if (!validation.ok) {
    return validation;
  }

  return {
    ok: true,
    store: {
      ...store,
      cards: store.cards.map((card) =>
        card.id === cardId && card.kind === 'standard'
          ? {
              ...card,
              question: validation.question,
              answer: validation.answer,
            }
          : card
      ),
    },
  };
}

/** Delete a flashcard and clean up any active study session reference to it. */
export function deleteCard(
  store: LeitnerStore,
  cardId: string
): StoreMutationResult {
  const exists = store.cards.some((card) => card.id === cardId);
  if (!exists) {
    return { ok: false, error: 'Flashcard not found.' };
  }

  return {
    ok: true,
    store: {
      ...store,
      cards: store.cards.filter((card) => card.id !== cardId),
      activeSession: removeCardFromSession(store.activeSession, cardId),
    },
  };
}
