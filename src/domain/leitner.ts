import { BOX_INTERVAL_UNITS, MS_PER_DAY, MS_PER_MINUTE } from './constants';
import type { Flashcard, LeitnerBoxNumber, Settings } from './types';

/** Lookup table mapping each box to its next box after a correct answer. */
const NEXT_BOX_ON_CORRECT: Readonly<Record<LeitnerBoxNumber, LeitnerBoxNumber>> = {
  1: 2,
  2: 3,
  3: 4,
  4: 5,
  5: 5,
};

/** Result of applying a single review outcome to a flashcard. */
export interface ReviewOutcome {
  updatedCard: Flashcard;
  boxChanged: boolean;
}

/** Return initial scheduling metadata for a newly created card (Box 1, due immediately). */
export function getInitialSchedule(now: number): {
  box: LeitnerBoxNumber;
  nextReviewAt: number;
} {
  return {
    box: 1,
    nextReviewAt: now,
  };
}

/** Compute the next Leitner box from the current box and answer correctness. */
export function getNextBox(
  currentBox: LeitnerBoxNumber,
  knewIt: boolean
): LeitnerBoxNumber {
  if (!knewIt) {
    return 1;
  }
  return NEXT_BOX_ON_CORRECT[currentBox];
}

/** Compute review interval in milliseconds for the given box and mode. */
export function getIntervalMs(
  box: LeitnerBoxNumber,
  testModeMinutes: boolean
): number {
  const unitMs = testModeMinutes ? MS_PER_MINUTE : MS_PER_DAY;
  return BOX_INTERVAL_UNITS[box] * unitMs;
}

/**
 * Apply a review answer to a card without mutating the original card.
 * The next review timestamp is always computed from the card's new box.
 */
export function applyReviewOutcome(
  card: Flashcard,
  knewIt: boolean,
  settings: Pick<Settings, 'testModeMinutes'>,
  now: number
): ReviewOutcome {
  const nextBox = getNextBox(card.box, knewIt);
  const nextReviewAt = now + getIntervalMs(nextBox, settings.testModeMinutes);
  const boxChanged = nextBox !== card.box;

  const updatedCard: Flashcard =
    card.kind === 'standard'
      ? { ...card, box: nextBox, nextReviewAt }
      : { ...card, box: nextBox, nextReviewAt };

  return { updatedCard, boxChanged };
}

/** Return true when a card's scheduled review time has arrived or passed. */
export function isCardDue(card: Flashcard, now: number): boolean {
  return card.nextReviewAt <= now;
}

/** Return due cards ordered from oldest nextReviewAt to newest, without mutating input. */
export function getDueCardsSorted(
  cards: readonly Flashcard[],
  now: number
): Flashcard[] {
  return cards
    .filter((card) => isCardDue(card, now))
    .sort((a, b) => {
      if (a.nextReviewAt !== b.nextReviewAt) {
        return a.nextReviewAt - b.nextReviewAt;
      }
      if (a.createdAt !== b.createdAt) {
        return a.createdAt - b.createdAt;
      }
      return a.id.localeCompare(b.id);
    });
}
