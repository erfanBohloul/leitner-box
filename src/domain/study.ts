import { TIMED_WARNING_THRESHOLD_MS } from './constants';
import { applyReviewOutcome, getDueCardsSorted } from './leitner';
import type {
  Flashcard,
  LeitnerStore,
  SessionSummary,
  StudySession,
} from './types';

export type StartSessionResult =
  | { ok: true; store: LeitnerStore; session: StudySession }
  | { ok: false; reason: 'deck-not-found' }
  | { ok: false; reason: 'active-session-exists'; activeSession: StudySession }
  | { ok: false; reason: 'no-cards' }
  | { ok: false; reason: 'none-due'; nearestReviewAt: number };

export type AnswerCardResult =
  | { ok: true; store: LeitnerStore; finishedSession: StudySession | null }
  | { ok: false; reason: 'no-active-session' | 'card-not-found' | 'stale-card' };

export interface AnswerCardOptions {
  expectedCardId?: string;
  timedOut?: boolean;
}

export type EndSessionResult =
  | { ok: true; store: LeitnerStore; finishedSession: StudySession }
  | { ok: false; reason: 'no-active-session' };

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
  sessionId: string = generateSessionId(),
  isTimed: boolean = store.settings.timedModeDefault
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
    isTimed,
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

/** Return the active flashcard for the current session index, or null if unavailable. */
export function getCurrentStudyCard(store: LeitnerStore): Flashcard | null {
  const session = store.activeSession;
  if (session === null) {
    return null;
  }
  const currentCardId = session.cardIds[session.currentIndex];
  if (currentCardId === undefined) {
    return null;
  }
  return store.cards.find((card) => card.id === currentCardId) ?? null;
}

/**
 * Record an answer for the active card, persist its updated Leitner box and interval,
 * and advance or finish the session. Remaining cards stay untouched.
 */
export function answerCurrentCard(
  store: LeitnerStore,
  knewIt: boolean,
  now: number = Date.now(),
  options?: AnswerCardOptions
): AnswerCardResult {
  const session = store.activeSession;
  if (session === null) {
    return { ok: false, reason: 'no-active-session' };
  }

  const currentCardId = session.cardIds[session.currentIndex];
  if (
    options?.expectedCardId !== undefined &&
    currentCardId !== options.expectedCardId
  ) {
    return { ok: false, reason: 'stale-card' };
  }

  const currentCard =
    currentCardId !== undefined
      ? store.cards.find((card) => card.id === currentCardId)
      : undefined;

  if (currentCard === undefined) {
    return { ok: false, reason: 'card-not-found' };
  }

  const timedOut = options?.timedOut === true;
  const effectiveKnewIt = timedOut ? false : knewIt;

  const { updatedCard, boxChanged } = applyReviewOutcome(
    currentCard,
    effectiveKnewIt,
    store.settings,
    now
  );

  const nextCards = store.cards.map((card) =>
    card.id === currentCard.id ? updatedCard : card
  );

  const updatedCountsSession: StudySession = {
    ...session,
    correctCount: session.correctCount + (effectiveKnewIt ? 1 : 0),
    wrongCount: session.wrongCount + (effectiveKnewIt ? 0 : 1),
    boxChangedCount: session.boxChangedCount + (boxChanged ? 1 : 0),
    timedOutCount: session.timedOutCount + (timedOut ? 1 : 0),
  };

  const nextIndex = session.currentIndex + 1;
  if (nextIndex >= session.cardIds.length) {
    return {
      ok: true,
      finishedSession: updatedCountsSession,
      store: {
        ...store,
        cards: nextCards,
        activeSession: null,
      },
    };
  }

  const nextSession: StudySession = {
    ...updatedCountsSession,
    currentIndex: nextIndex,
  };

  return {
    ok: true,
    finishedSession: null,
    store: {
      ...store,
      cards: nextCards,
      activeSession: nextSession,
    },
  };
}

/**
 * End the active study session early without altering unanswered cards.
 * Clears activeSession so another session can be started afterwards.
 */
export function endStudySessionEarly(store: LeitnerStore): EndSessionResult {
  if (store.activeSession === null) {
    return { ok: false, reason: 'no-active-session' };
  }

  const finishedSession = store.activeSession;
  return {
    ok: true,
    finishedSession,
    store: {
      ...store,
      activeSession: null,
    },
  };
}

/** Build the final summary snapshot for a completed or early-ended study session. */
export function buildSessionSummary(
  session: StudySession,
  endedAt: number = Date.now()
): SessionSummary {
  return {
    deckId: session.deckId,
    isTimed: session.isTimed,
    startedAt: session.startedAt,
    endedAt: Math.max(session.startedAt, endedAt),
    correctCount: session.correctCount,
    wrongCount: session.wrongCount,
    boxChangedCount: session.boxChangedCount,
    timedOutCount: session.timedOutCount,
  };
}

/** Compute rounded success percentage (0..100), returning 0 when no answers were recorded. */
export function getSuccessPercentage(
  correctCount: number,
  wrongCount: number
): number {
  const total = correctCount + wrongCount;
  if (total <= 0) {
    return 0;
  }
  return Math.round((correctCount / total) * 100);
}

/** Format elapsed session time in a compact human-readable form. */
export function formatSessionDuration(
  startedAt: number,
  endedAt: number
): string {
  const totalSeconds = Math.max(0, Math.round((endedAt - startedAt) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

/** Compute clamped remaining milliseconds from a wall-clock deadline. */
export function getRemainingTimeMs(deadlineMs: number, now: number): number {
  return Math.max(0, deadlineMs - now);
}

/** Convert remaining milliseconds to whole display seconds rounded up. */
export function getRemainingSecondsCeil(remainingMs: number): number {
  return Math.max(0, Math.ceil(remainingMs / 1000));
}

/** Return true during the final 5-second warning window of timed mode. */
export function isTimedWarningActive(remainingMs: number): boolean {
  return remainingMs <= TIMED_WARNING_THRESHOLD_MS;
}
