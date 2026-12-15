import { getDueCardsSorted } from './leitner';
import type { Flashcard, LeitnerStore, StudySession } from './types';

export type StartSessionResult =
  | { ok: true; store: LeitnerStore; session: StudySession }
  | { ok: false; reason: 'deck-not-found' }
  | { ok: false; reason: 'active-session-exists'; activeSession: StudySession }
  | { ok: false; reason: 'no-cards' }
  | { ok: false; reason: 'none-due'; nearestReviewAt: number };

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Find the earliest upcoming nextReviewAt strictly after `now` for a deck,
 * or null if no future cards exist in that deck.
 */
export function getNearestUpcomingReviewAt(
  cards: readonly Flashcard[],
  deckId: string,
  now: number
): number | null {
  let nearest: number | null = null;
  for (const card of cards) {
    if (card.deckId !== deckId || card.nextReviewAt <= now) {
      continue;
    }
    if (nearest === null || card.nextReviewAt < nearest) {
      nearest = card.nextReviewAt;
    }
  }
  return nearest;
}

/**
 * Start a study session for due cards in a deck, ordered oldest-due first.
 * Enforces at most one unfinished session at a time and blocks when no cards are due.
 */
export function startStudySession(
  store: LeitnerStore,
  deckId: string,
  now: number = Date.now(),
  sessionId: string = generateSessionId()
): StartSessionResult {
  const deckExists = store.decks.some((deck) => deck.id === deckId);
  if (!deckExists) {
    return { ok: false, reason: 'deck-not-found' };
  }

  if (store.activeSession !== null) {
    return {
      ok: false,
      reason: 'active-session-exists',
      activeSession: store.activeSession,
    };
  }

  const deckCards = store.cards.filter((card) => card.deckId === deckId);
  if (deckCards.length === 0) {
    return { ok: false, reason: 'no-cards' };
  }

  const dueCards = getDueCardsSorted(deckCards, now);
  if (dueCards.length === 0) {
    const nearest = getNearestUpcomingReviewAt(deckCards, deckId, now);
    if (nearest === null) {
      return { ok: false, reason: 'no-cards' };
    }
    return {
      ok: false,
      reason: 'none-due',
      nearestReviewAt: nearest,
    };
  }

  const session: StudySession = {
    id: sessionId,
    deckId,
    cardIds: dueCards.map((card) => card.id),
    currentIndex: 0,
    isTimed: false,
    startedAt: now,
    correctCount: 0,
    wrongCount: 0,
    boxChangedCount: 0,
    timedOutCount: 0,
  };

  return {
    ok: true,
    session,
    store: {
      ...store,
      activeSession: session,
    },
  };
}
