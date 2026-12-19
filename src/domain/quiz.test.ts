import { describe, expect, it } from 'vitest';
import { createEmptyStore } from './constants';
import { createClozeNote } from './cloze';
import { createDeck, createStandardCard } from './decks';
import {
  advanceWrittenQuiz,
  getQuizSummary,
  isWrittenAnswerCorrect,
  startWrittenQuiz,
  submitWrittenQuizAnswer,
} from './quiz';
import type { LeitnerBoxNumber, LeitnerStore } from './types';

describe('written quiz domain logic (Task 11)', () => {
  it('handles missing decks and empty decks cleanly', () => {
    const d1 = createDeck(createEmptyStore(), 'Empty Deck', 1_000, 'deck-1');
    if (!d1.ok) throw new Error('deck setup failed');

    expect(
      startWrittenQuiz(d1.store.decks, d1.store.cards, 'missing-deck')
    ).toEqual({
      ok: false,
      reason: 'deck-not-found',
    });

    expect(startWrittenQuiz(d1.store.decks, d1.store.cards, 'deck-1')).toEqual({
      ok: false,
      reason: 'no-cards',
    });
  });

  it('compares answers case-insensitively while ignoring leading/trailing whitespace and preserving interior checks', () => {
    expect(isWrittenAnswerCorrect('Paris', 'Paris')).toBe(true);
    expect(isWrittenAnswerCorrect('  Paris \n\t ', 'Paris')).toBe(true);
    expect(isWrittenAnswerCorrect('   paris', '  Paris  ')).toBe(true);
    expect(isWrittenAnswerCorrect('DaR', 'dar')).toBe(true);
    expect(isWrittenAnswerCorrect(' YOU ', 'you')).toBe(true);
    expect(isWrittenAnswerCorrect('New   York', 'New York')).toBe(false);
    expect(isWrittenAnswerCorrect('   ', 'Paris')).toBe(false);
  });

  it('quizzes due, non-due, standard, and cloze cards, records mistakes, and never mutates card schedules', () => {
    const d1 = createDeck(createEmptyStore(), 'Mixed Deck', 1_000, 'deck-1');
    if (!d1.ok) throw new Error('deck setup failed');
    const c1 = createStandardCard(
      d1.store,
      'deck-1',
      'Capital of Japan?',
      'Tokyo',
      1_000,
      'c1'
    );
    if (!c1.ok) throw new Error('c1 failed');

    let seq = 0;
    const cloze = createClozeNote(
      c1.store,
      'deck-1',
      'Water boils at [[100]] C.',
      2_000,
      'note-1',
      () => `cloze-${++seq}`
    );
    if (!cloze.ok) throw new Error('cloze failed');

    const promotedBox: LeitnerBoxNumber = 4;
    const store: LeitnerStore = {
      ...cloze.store,
      cards: cloze.store.cards.map((card) =>
        card.id === 'c1'
          ? { ...card, box: promotedBox, nextReviewAt: 9_999_999 }
          : card
      ),
    };
    const originalCardsSnapshot = JSON.stringify(store.cards);

    const started = startWrittenQuiz(store.decks, store.cards, 'deck-1');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    // Includes both Box 4 future card and Box 1 cloze card
    expect(started.quiz.cards).toHaveLength(2);
    expect(started.quiz.phase).toBe('answering');
    expect(started.quiz.cards[0]?.question).toBe('Capital of Japan?');

    // Wrong phase guard before submitting
    expect(advanceWrittenQuiz(started.quiz)).toEqual({
      ok: false,
      reason: 'not-in-feedback',
    });

    // Card 1: Correct with leading/trailing spaces
    const step1 = submitWrittenQuizAnswer(started.quiz, '  Tokyo  ');
    expect(step1.ok).toBe(true);
    if (!step1.ok) return;
    expect(step1.quiz.phase).toBe('feedback');
    expect(step1.quiz.lastAttempt).toEqual({
      cardId: 'c1',
      question: 'Capital of Japan?',
      userAnswer: 'Tokyo',
      correctAnswer: 'Tokyo',
      isCorrect: true,
    });

    // Double submit during feedback is blocked
    expect(submitWrittenQuizAnswer(step1.quiz, 'Osaka')).toEqual({
      ok: false,
      reason: 'not-awaiting-answer',
    });

    const next1 = advanceWrittenQuiz(step1.quiz);
    expect(next1.ok).toBe(true);
    if (!next1.ok) return;
    expect(next1.quiz.phase).toBe('answering');
    expect(next1.quiz.currentIndex).toBe(1);
    expect(next1.quiz.cards[1]?.question).toBe('Water boils at [...] C.');

    // Card 2 (cloze): Wrong answer
    const step2 = submitWrittenQuizAnswer(next1.quiz, ' 90 ');
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;
    expect(step2.quiz.lastAttempt?.isCorrect).toBe(false);

    const finished = advanceWrittenQuiz(step2.quiz);
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    expect(finished.quiz.phase).toBe('completed');

    expect(getQuizSummary(finished.quiz)).toEqual({
      totalCards: 2,
      totalAnswered: 2,
      correctCount: 1,
      wrongCount: 1,
      mistakes: [
        {
          cardId: 'cloze-1',
          question: 'Water boils at [...] C.',
          userAnswer: '90',
          correctAnswer: '100',
        },
      ],
    });

    // Original cards array (boxes and nextReviewAt) untouched
    expect(JSON.stringify(store.cards)).toBe(originalCardsSnapshot);
  });
});
