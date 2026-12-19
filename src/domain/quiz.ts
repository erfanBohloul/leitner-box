import type { Deck, Flashcard } from './types';

export interface QuizCardSnapshot {
  cardId: string;
  question: string;
  expectedAnswer: string;
}

export interface QuizAttempt {
  cardId: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
}

export interface QuizMistake {
  cardId: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
}

export type QuizPhase = 'answering' | 'feedback' | 'completed';

export interface WrittenQuizState {
  deckId: string;
  deckName: string;
  cards: QuizCardSnapshot[];
  currentIndex: number;
  phase: QuizPhase;
  attempts: QuizAttempt[];
  lastAttempt: QuizAttempt | null;
}

export interface QuizSummary {
  totalCards: number;
  totalAnswered: number;
  correctCount: number;
  wrongCount: number;
  mistakes: QuizMistake[];
}

export type StartWrittenQuizResult =
  | { ok: true; quiz: WrittenQuizState }
  | { ok: false; reason: 'deck-not-found' | 'no-cards' };

export type WrittenQuizStepResult =
  | { ok: true; quiz: WrittenQuizState }
  | {
      ok: false;
      reason: 'not-awaiting-answer' | 'not-in-feedback' | 'invalid-index';
    };

/** Compare user answer to expected answer case-insensitively while ignoring leading and trailing whitespace. */
export function isWrittenAnswerCorrect(
  userAnswer: string,
  expectedAnswer: string
): boolean {
  return (
    userAnswer.trim().toLowerCase() === expectedAnswer.trim().toLowerCase()
  );
}

/**
 * Create an independent written-quiz session over all cards in a deck.
 * Uses immutable snapshots so practice never mutates Leitner boxes or review times.
 */
export function startWrittenQuiz(
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  deckId: string
): StartWrittenQuizResult {
  const deck = decks.find((item) => item.id === deckId);
  if (deck === undefined) {
    return { ok: false, reason: 'deck-not-found' };
  }

  const deckCards = cards
    .filter((card) => card.deckId === deckId)
    .sort((a, b) => a.createdAt - b.createdAt);

  if (deckCards.length === 0) {
    return { ok: false, reason: 'no-cards' };
  }

  const snapshots: QuizCardSnapshot[] = deckCards.map((card) => ({
    cardId: card.id,
    question: card.question,
    expectedAnswer: card.answer,
  }));

  return {
    ok: true,
    quiz: {
      deckId: deck.id,
      deckName: deck.name,
      cards: snapshots,
      currentIndex: 0,
      phase: 'answering',
      attempts: [],
      lastAttempt: null,
    },
  };
}

/** Grade the typed answer for the active quiz card and reveal immediate feedback. */
export function submitWrittenQuizAnswer(
  quiz: WrittenQuizState,
  userAnswer: string
): WrittenQuizStepResult {
  if (quiz.phase !== 'answering') {
    return { ok: false, reason: 'not-awaiting-answer' };
  }

  const currentCard = quiz.cards[quiz.currentIndex];
  if (currentCard === undefined) {
    return { ok: false, reason: 'invalid-index' };
  }

  const isCorrect = isWrittenAnswerCorrect(
    userAnswer,
    currentCard.expectedAnswer
  );
  const attempt: QuizAttempt = {
    cardId: currentCard.cardId,
    question: currentCard.question,
    userAnswer: userAnswer.trim(),
    correctAnswer: currentCard.expectedAnswer,
    isCorrect,
  };

  return {
    ok: true,
    quiz: {
      ...quiz,
      phase: 'feedback',
      attempts: [...quiz.attempts, attempt],
      lastAttempt: attempt,
    },
  };
}

/** Move from the feedback view to the next card or finalize the quiz summary. */
export function advanceWrittenQuiz(
  quiz: WrittenQuizState
): WrittenQuizStepResult {
  if (quiz.phase !== 'feedback') {
    return { ok: false, reason: 'not-in-feedback' };
  }

  const nextIndex = quiz.currentIndex + 1;
  if (nextIndex >= quiz.cards.length) {
    return {
      ok: true,
      quiz: {
        ...quiz,
        phase: 'completed',
        lastAttempt: null,
      },
    };
  }

  return {
    ok: true,
    quiz: {
      ...quiz,
      currentIndex: nextIndex,
      phase: 'answering',
      lastAttempt: null,
    },
  };
}

/** Aggregate total correct/wrong counts and mistake details for the quiz summary. */
export function getQuizSummary(quiz: WrittenQuizState): QuizSummary {
  let correctCount = 0;
  let wrongCount = 0;
  const mistakes: QuizMistake[] = [];

  for (const attempt of quiz.attempts) {
    if (attempt.isCorrect) {
      correctCount += 1;
    } else {
      wrongCount += 1;
      mistakes.push({
        cardId: attempt.cardId,
        question: attempt.question,
        userAnswer: attempt.userAnswer,
        correctAnswer: attempt.correctAnswer,
      });
    }
  }

  return {
    totalCards: quiz.cards.length,
    totalAnswered: quiz.attempts.length,
    correctCount,
    wrongCount,
    mistakes,
  };
}
