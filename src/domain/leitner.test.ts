import { describe, expect, it } from 'vitest';
import { MS_PER_DAY, MS_PER_MINUTE } from './constants';
import {
  applyReviewOutcome,
  getDueCardsSorted,
  getInitialSchedule,
  getIntervalMs,
  getNextBox,
  isCardDue,
} from './leitner';
import type { ClozeFlashcard, LeitnerBoxNumber, StandardFlashcard } from './types';

function makeStandardCard(
  overrides: Partial<StandardFlashcard> = {}
): StandardFlashcard {
  return {
    id: 'card-1',
    deckId: 'deck-1',
    kind: 'standard',
    question: 'What is spaced repetition?',
    answer: 'Reviewing at increasing intervals.',
    box: 1,
    nextReviewAt: 1_000_000,
    createdAt: 900_000,
    ...overrides,
  };
}

function makeClozeCard(
  overrides: Partial<ClozeFlashcard> = {}
): ClozeFlashcard {
  return {
    id: 'cloze-1',
    deckId: 'deck-1',
    kind: 'cloze',
    question: 'The capital of France is [...].',
    answer: 'Paris',
    box: 2,
    nextReviewAt: 1_000_000,
    createdAt: 900_000,
    clozeNoteId: 'note-1',
    clozeBlankKey: 'Paris#0',
    ...overrides,
  };
}

describe('Leitner box pure logic', () => {
  it('initializes new cards in Box 1 and immediately due', () => {
    const now = 1_700_000_000_000;
    const schedule = getInitialSchedule(now);
    const card = makeStandardCard({ ...schedule, createdAt: now });

    expect(schedule).toEqual({ box: 1, nextReviewAt: now });
    expect(isCardDue(card, now)).toBe(true);
  });

  it('implements the 5-box x 2-answer transition and days interval table', () => {
    const now = 1_700_000_000_000;
    const normalSettings = { testModeMinutes: false };

    const cases: ReadonlyArray<{
      fromBox: LeitnerBoxNumber;
      knewIt: boolean;
      expectedBox: LeitnerBoxNumber;
      expectedDays: number;
      expectedBoxChanged: boolean;
    }> = [
      { fromBox: 1, knewIt: true, expectedBox: 2, expectedDays: 2, expectedBoxChanged: true },
      { fromBox: 2, knewIt: true, expectedBox: 3, expectedDays: 4, expectedBoxChanged: true },
      { fromBox: 3, knewIt: true, expectedBox: 4, expectedDays: 8, expectedBoxChanged: true },
      { fromBox: 4, knewIt: true, expectedBox: 5, expectedDays: 16, expectedBoxChanged: true },
      { fromBox: 5, knewIt: true, expectedBox: 5, expectedDays: 16, expectedBoxChanged: false },
      { fromBox: 1, knewIt: false, expectedBox: 1, expectedDays: 1, expectedBoxChanged: false },
      { fromBox: 2, knewIt: false, expectedBox: 1, expectedDays: 1, expectedBoxChanged: true },
      { fromBox: 3, knewIt: false, expectedBox: 1, expectedDays: 1, expectedBoxChanged: true },
      { fromBox: 4, knewIt: false, expectedBox: 1, expectedDays: 1, expectedBoxChanged: true },
      { fromBox: 5, knewIt: false, expectedBox: 1, expectedDays: 1, expectedBoxChanged: true },
    ];

    for (const testCase of cases) {
      expect(getNextBox(testCase.fromBox, testCase.knewIt)).toBe(testCase.expectedBox);
      expect(getIntervalMs(testCase.expectedBox, false)).toBe(
        testCase.expectedDays * MS_PER_DAY
      );

      const card = makeStandardCard({ box: testCase.fromBox });
      const result = applyReviewOutcome(card, testCase.knewIt, normalSettings, now);

      expect(result.boxChanged).toBe(testCase.expectedBoxChanged);
      expect(result.updatedCard.box).toBe(testCase.expectedBox);
      expect(result.updatedCard.nextReviewAt).toBe(
        now + testCase.expectedDays * MS_PER_DAY
      );
    }
  });

  it('uses minutes instead of days when testModeMinutes is enabled', () => {
    const now = 5_000_000;
    const testSettings = { testModeMinutes: true };

    expect(getIntervalMs(1, true)).toBe(1 * MS_PER_MINUTE);
    expect(getIntervalMs(2, true)).toBe(2 * MS_PER_MINUTE);
    expect(getIntervalMs(3, true)).toBe(4 * MS_PER_MINUTE);
    expect(getIntervalMs(4, true)).toBe(8 * MS_PER_MINUTE);
    expect(getIntervalMs(5, true)).toBe(16 * MS_PER_MINUTE);

    const promoted = applyReviewOutcome(
      makeStandardCard({ box: 3 }),
      true,
      testSettings,
      now
    );
    expect(promoted.updatedCard.box).toBe(4);
    expect(promoted.updatedCard.nextReviewAt).toBe(now + 8 * MS_PER_MINUTE);

    const reset = applyReviewOutcome(
      makeStandardCard({ box: 4 }),
      false,
      testSettings,
      now
    );
    expect(reset.updatedCard.box).toBe(1);
    expect(reset.updatedCard.nextReviewAt).toBe(now + 1 * MS_PER_MINUTE);
  });

  it('does not mutate the input card and preserves cloze metadata', () => {
    const now = 2_000_000;
    const clozeCard = makeClozeCard({ box: 2, nextReviewAt: 1_000_000 });
    const snapshot = { ...clozeCard };

    const result = applyReviewOutcome(
      clozeCard,
      true,
      { testModeMinutes: false },
      now
    );

    expect(clozeCard).toEqual(snapshot);
    expect(result.updatedCard).not.toBe(clozeCard);
    expect(result.updatedCard.kind).toBe('cloze');
    if (result.updatedCard.kind === 'cloze') {
      expect(result.updatedCard.clozeNoteId).toBe('note-1');
      expect(result.updatedCard.clozeBlankKey).toBe('Paris#0');
    }
  });

  it('checks due boundary accurately (nextReviewAt <= now)', () => {
    const now = 1_000_000;

    expect(isCardDue(makeStandardCard({ nextReviewAt: now - 1 }), now)).toBe(true);
    expect(isCardDue(makeStandardCard({ nextReviewAt: now }), now)).toBe(true);
    expect(isCardDue(makeStandardCard({ nextReviewAt: now + 1 }), now)).toBe(false);
  });

  it('filters due cards, sorts oldest-due first, and keeps input array immutable', () => {
    const now = 10_000;
    const futureCard = makeStandardCard({ id: 'future', nextReviewAt: 10_001, createdAt: 1 });
    const newerDue = makeStandardCard({ id: 'newer-due', nextReviewAt: 9_000, createdAt: 3 });
    const oldestDue = makeStandardCard({ id: 'oldest-due', nextReviewAt: 2_000, createdAt: 2 });
    const exactDue = makeStandardCard({ id: 'exact-due', nextReviewAt: 10_000, createdAt: 4 });
    const tieOlderCreated = makeStandardCard({ id: 'tie-b', nextReviewAt: 5_000, createdAt: 10 });
    const tieNewerCreated = makeStandardCard({ id: 'tie-a', nextReviewAt: 5_000, createdAt: 20 });

    const original = [
      futureCard,
      newerDue,
      tieNewerCreated,
      oldestDue,
      exactDue,
      tieOlderCreated,
    ];
    const originalOrder = original.map((c) => c.id);

    const sortedDue = getDueCardsSorted(original, now);

    expect(sortedDue.map((c) => c.id)).toEqual([
      'oldest-due',
      'tie-b',
      'tie-a',
      'newer-due',
      'exact-due',
    ]);
    expect(original.map((c) => c.id)).toEqual(originalOrder);
  });

  it('returns an empty list when there are no cards or no due cards', () => {
    const now = 10_000;
    expect(getDueCardsSorted([], now)).toEqual([]);
    expect(
      getDueCardsSorted([makeStandardCard({ nextReviewAt: now + 500 })], now)
    ).toEqual([]);
  });
});
