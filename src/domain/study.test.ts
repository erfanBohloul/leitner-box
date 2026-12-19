import { describe, expect, it } from 'vitest';
import { createEmptyStore, MS_PER_DAY, MS_PER_MINUTE } from './constants';
import { createClozeNote } from './cloze';
import { createDeck, createStandardCard } from './decks';
import {
  loadStoreFromStorage,
  saveStoreToStorage,
  type StorageBackend,
} from './storage';
import {
  answerCurrentCard,
  buildSessionSummary,
  canRedoStudy,
  canUndoStudy,
  createEmptyStudyHistory,
  endStudySessionEarly,
  formatSessionDuration,
  getCurrentStudyCard,
  getNearestUpcomingReviewAt,
  getRemainingSecondsCeil,
  getRemainingTimeMs,
  getSuccessPercentage,
  isTimedWarningActive,
  pushStudyHistoryEntry,
  redoStudyAnswer,
  startStudySession,
  undoStudyAnswer,
} from './study';
import type { LeitnerStore } from './types';

function makeStoreWithDeck(): LeitnerStore {
  const deckRes = createDeck(createEmptyStore(), 'Algorithms', 1_000, 'deck-1');
  if (!deckRes.ok) {
    throw new Error('Failed to create test deck');
  }
  return deckRes.store;
}

describe('study session Stage 1: starting', () => {
  it('fails cleanly when deck does not exist or has no cards', () => {
    const store = makeStoreWithDeck();

    expect(startStudySession(store, 'missing-deck', 5_000, 's1')).toEqual({
      ok: false,
      reason: 'deck-not-found',
    });

    expect(startStudySession(store, 'deck-1', 5_000, 's1')).toEqual({
      ok: false,
      reason: 'no-cards',
    });
  });

  it('blocks starting when no cards are due and returns nearest upcoming review time', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card creation failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 1_000, 'c2');
    if (!c2.ok) throw new Error('card creation failed');

    store = {
      ...c2.store,
      cards: c2.store.cards.map((card) =>
        card.id === 'c1'
          ? { ...card, nextReviewAt: 20_000 }
          : { ...card, nextReviewAt: 12_000 }
      ),
    };

    expect(getNearestUpcomingReviewAt(store.cards, 'deck-1', 5_000)).toBe(12_000);
    expect(startStudySession(store, 'deck-1', 5_000, 's1')).toEqual({
      ok: false,
      reason: 'none-due',
      nearestReviewAt: 12_000,
    });
    expect(store.activeSession).toBeNull();
  });

  it('queues due cards oldest-due first and ignores future or other-deck cards', () => {
    let store = makeStoreWithDeck();
    const otherDeck = createDeck(store, 'Other', 1_000, 'deck-2');
    if (!otherDeck.ok) throw new Error('deck creation failed');
    store = otherDeck.store;

    const c1 = createStandardCard(store, 'deck-1', 'Newer due', 'A1', 4_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Oldest due', 'A2', 1_000, 'c2');
    if (!c2.ok) throw new Error('card failed');
    const c3 = createStandardCard(c2.store, 'deck-1', 'Future card', 'A3', 9_000, 'c3');
    if (!c3.ok) throw new Error('card failed');
    const c4 = createStandardCard(c3.store, 'deck-2', 'Other deck', 'A4', 500, 'c4');
    if (!c4.ok) throw new Error('card failed');

    const started = startStudySession(c4.store, 'deck-1', 5_000, 'session-1');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    expect(started.session).toEqual({
      id: 'session-1',
      deckId: 'deck-1',
      cardIds: ['c2', 'c1'],
      currentIndex: 0,
      isTimed: false,
      startedAt: 5_000,
      correctCount: 0,
      wrongCount: 0,
      boxChangedCount: 0,
      timedOutCount: 0,
    });
    expect(started.store.activeSession).toEqual(started.session);
  });

  it('enforces at most one unfinished session at a time', () => {
    let store = makeStoreWithDeck();
    const otherDeck = createDeck(store, 'Other', 1_000, 'deck-2');
    if (!otherDeck.ok) throw new Error('deck failed');
    const c1 = createStandardCard(otherDeck.store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-2', 'Q2', 'A2', 1_000, 'c2');
    if (!c2.ok) throw new Error('card failed');

    const first = startStudySession(c2.store, 'deck-1', 2_000, 's1');
    if (!first.ok) throw new Error('start failed');

    const second = startStudySession(first.store, 'deck-2', 3_000, 's2');
    expect(second).toEqual({
      ok: false,
      reason: 'active-session-exists',
      activeSession: first.session,
    });
  });
});

describe('study session Stage 2: answering and leaving mid-session', () => {
  function createMemoryStorage(): StorageBackend {
    const data: Record<string, string> = {};
    return {
      getItem(key: string): string | null {
        return Object.prototype.hasOwnProperty.call(data, key)
          ? data[key] ?? null
          : null;
      },
      setItem(key: string, value: string): void {
        data[key] = value;
      },
    };
  }

  it('returns error when answering without an active session', () => {
    const store = makeStoreWithDeck();
    expect(answerCurrentCard(store, true, 5_000)).toEqual({
      ok: false,
      reason: 'no-active-session',
    });
    expect(getCurrentStudyCard(store)).toBeNull();
  });

  it('persists answered card state and resumes mid-session on exact next card after reload', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card failed');
    const c3 = createStandardCard(c2.store, 'deck-1', 'Q3', 'A3', 3_000, 'c3');
    if (!c3.ok) throw new Error('card failed');

    const started = startStudySession(c3.store, 'deck-1', 5_000, 's1');
    if (!started.ok) throw new Error('start failed');
    store = started.store;

    expect(getCurrentStudyCard(store)?.id).toBe('c1');

    // Answer Card 1 as known -> moves to Box 2, session moves to Card 2 (index 1)
    const afterOne = answerCurrentCard(store, true, 6_000);
    expect(afterOne.ok).toBe(true);
    if (!afterOne.ok) return;
    expect(afterOne.finishedSession).toBeNull();

    // Simulate closing/reloading page mid-session via LocalStorage round-trip
    const storage = createMemoryStorage();
    expect(saveStoreToStorage(storage, afterOne.store)).toEqual({ ok: true });
    const reloaded = loadStoreFromStorage(storage);
    expect(reloaded.status).toBe('ok');

    expect(getCurrentStudyCard(reloaded.store)?.id).toBe('c2');
    expect(reloaded.store.activeSession).toEqual({
      id: 's1',
      deckId: 'deck-1',
      cardIds: ['c1', 'c2', 'c3'],
      currentIndex: 1,
      isTimed: false,
      startedAt: 5_000,
      correctCount: 1,
      wrongCount: 0,
      boxChangedCount: 1,
      timedOutCount: 0,
    });

    // Answered card c1 updated; unanswered c2 and c3 remain completely unchanged
    const reloadedC1 = reloaded.store.cards.find((c) => c.id === 'c1');
    const reloadedC2 = reloaded.store.cards.find((c) => c.id === 'c2');
    const reloadedC3 = reloaded.store.cards.find((c) => c.id === 'c3');
    expect(reloadedC1?.box).toBe(2);
    expect(reloadedC1?.nextReviewAt).toBe(6_000 + 2 * MS_PER_DAY);
    expect(reloadedC2?.box).toBe(1);
    expect(reloadedC2?.nextReviewAt).toBe(2_000);
    expect(reloadedC3?.box).toBe(1);
    expect(reloadedC3?.nextReviewAt).toBe(3_000);
  });
});

describe('study session Stage 3: ending normally and early', () => {
  it('completes normally after the last card, clears activeSession, and counts box changes accurately', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card failed');

    // Box 1 wrong stays Box 1 (boxChanged = false); Box 1 right moves to Box 2 (boxChanged = true)
    const started = startStudySession(c2.store, 'deck-1', 5_000, 's1');
    if (!started.ok) throw new Error('start failed');
    store = started.store;

    const first = answerCurrentCard(store, false, 6_000);
    if (!first.ok) throw new Error('answer 1 failed');
    expect(first.finishedSession).toBeNull();

    const second = answerCurrentCard(first.store, true, 7_000);
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.store.activeSession).toBeNull();
    expect(second.finishedSession).toEqual({
      id: 's1',
      deckId: 'deck-1',
      cardIds: ['c1', 'c2'],
      currentIndex: 1,
      isTimed: false,
      startedAt: 5_000,
      correctCount: 1,
      wrongCount: 1,
      boxChangedCount: 1,
      timedOutCount: 0,
    });
  });

  it('ends a session early, leaves unanswered cards untouched, and frees the single-session lock', () => {
    let store = makeStoreWithDeck();
    const deck2 = createDeck(store, 'Math', 1_000, 'deck-2');
    if (!deck2.ok) throw new Error('deck failed');
    const c1 = createStandardCard(deck2.store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card failed');
    const c3 = createStandardCard(c2.store, 'deck-2', 'Q3', 'A3', 2_000, 'c3');
    if (!c3.ok) throw new Error('card failed');

    expect(endStudySessionEarly(c3.store)).toEqual({
      ok: false,
      reason: 'no-active-session',
    });

    const started = startStudySession(c3.store, 'deck-1', 5_000, 's1');
    if (!started.ok) throw new Error('start failed');

    const afterOne = answerCurrentCard(started.store, true, 6_000);
    if (!afterOne.ok) throw new Error('answer failed');

    const ended = endStudySessionEarly(afterOne.store);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;

    expect(ended.store.activeSession).toBeNull();
    expect(ended.finishedSession).toEqual({
      id: 's1',
      deckId: 'deck-1',
      cardIds: ['c1', 'c2'],
      currentIndex: 1,
      isTimed: false,
      startedAt: 5_000,
      correctCount: 1,
      wrongCount: 0,
      boxChangedCount: 1,
      timedOutCount: 0,
    });

    // Unanswered c2 still has box 1 and original nextReviewAt 2_000
    const untouchedC2 = ended.store.cards.find((c) => c.id === 'c2');
    expect(untouchedC2?.box).toBe(1);
    expect(untouchedC2?.nextReviewAt).toBe(2_000);

    // Another deck can now start its own session
    const nextStart = startStudySession(ended.store, 'deck-2', 7_000, 's2');
    expect(nextStart.ok).toBe(true);
  });
});

describe('study session Stage 4: summarizing', () => {
  it('builds a summary with clamped end time and preserves counts', () => {
    const summary = buildSessionSummary(
      {
        id: 's1',
        deckId: 'deck-1',
        cardIds: ['c1', 'c2', 'c3'],
        currentIndex: 2,
        isTimed: false,
        startedAt: 10_000,
        correctCount: 2,
        wrongCount: 1,
        boxChangedCount: 2,
        timedOutCount: 0,
      },
      75_000
    );

    expect(summary).toEqual({
      deckId: 'deck-1',
      isTimed: false,
      startedAt: 10_000,
      endedAt: 75_000,
      correctCount: 2,
      wrongCount: 1,
      boxChangedCount: 2,
      timedOutCount: 0,
    });

    // Handles clock skew gracefully
    const clamped = buildSessionSummary(
      {
        id: 's2',
        deckId: 'deck-1',
        cardIds: ['c1'],
        currentIndex: 0,
        isTimed: false,
        startedAt: 20_000,
        correctCount: 0,
        wrongCount: 0,
        boxChangedCount: 0,
        timedOutCount: 0,
      },
      10_000
    );
    expect(clamped.endedAt).toBe(20_000);
  });

  it('computes rounded success percentages including zero-answer edge case', () => {
    expect(getSuccessPercentage(0, 0)).toBe(0);
    expect(getSuccessPercentage(2, 1)).toBe(67);
    expect(getSuccessPercentage(1, 2)).toBe(33);
    expect(getSuccessPercentage(4, 0)).toBe(100);
    expect(getSuccessPercentage(0, 3)).toBe(0);
  });

  it('formats elapsed duration cleanly across seconds, minutes, and hours', () => {
    expect(formatSessionDuration(10_000, 10_000)).toBe('0s');
    expect(formatSessionDuration(10_000, 52_000)).toBe('42s');
    expect(formatSessionDuration(0, 75_000)).toBe('1m 15s');
    expect(formatSessionDuration(0, 3_665_000)).toBe('1h 1m 5s');
    expect(formatSessionDuration(20_000, 10_000)).toBe('0s');
  });
});

describe('study session Task 6: timed mode domain logic', () => {
  it('respects explicit isTimed flag and timedModeDefault setting on start', () => {
    let store = makeStoreWithDeck();
    store = {
      ...store,
      settings: { ...store.settings, timedModeDefault: true },
    };
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');

    const defaultTimed = startStudySession(c1.store, 'deck-1', 2_000, 's1');
    expect(defaultTimed.ok).toBe(true);
    if (!defaultTimed.ok) return;
    expect(defaultTimed.session.isTimed).toBe(true);

    const overrideUntimed = startStudySession(
      c1.store,
      'deck-1',
      2_000,
      's2',
      false
    );
    expect(overrideUntimed.ok).toBe(true);
    if (!overrideUntimed.ok) return;
    expect(overrideUntimed.session.isTimed).toBe(false);
  });

  it('records timeout as wrong, increments timedOutCount, and blocks stale duplicate submissions', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card failed');

    // Start card 1 in Box 3 so timeout clearly resets it back to Box 1
    store = {
      ...c2.store,
      cards: c2.store.cards.map((card) =>
        card.id === 'c1' ? { ...card, box: 3 } : card
      ),
    };

    const started = startStudySession(store, 'deck-1', 5_000, 's1', true);
    if (!started.ok) throw new Error('start failed');

    const timedOut = answerCurrentCard(started.store, true, 20_000, {
      expectedCardId: 'c1',
      timedOut: true,
    });
    expect(timedOut.ok).toBe(true);
    if (!timedOut.ok) return;

    const updatedC1 = timedOut.store.cards.find((c) => c.id === 'c1');
    expect(updatedC1?.box).toBe(1);
    expect(timedOut.store.activeSession?.wrongCount).toBe(1);
    expect(timedOut.store.activeSession?.correctCount).toBe(0);
    expect(timedOut.store.activeSession?.timedOutCount).toBe(1);
    expect(timedOut.store.activeSession?.boxChangedCount).toBe(1);
    expect(timedOut.store.activeSession?.currentIndex).toBe(1);

    // Duplicate submission targeting c1 after advancing to c2 must be rejected cleanly
    const duplicate = answerCurrentCard(timedOut.store, true, 20_050, {
      expectedCardId: 'c1',
    });
    expect(duplicate).toEqual({ ok: false, reason: 'stale-card' });
  });

  it('computes wall-clock remaining ms, ceiling seconds, and 5-second warning boundaries', () => {
    const deadline = 25_000;
    expect(getRemainingTimeMs(deadline, 10_000)).toBe(15_000);
    expect(getRemainingTimeMs(deadline, 25_000)).toBe(0);
    expect(getRemainingTimeMs(deadline, 30_000)).toBe(0);

    expect(getRemainingSecondsCeil(15_000)).toBe(15);
    expect(getRemainingSecondsCeil(14_001)).toBe(15);
    expect(getRemainingSecondsCeil(5_000)).toBe(5);
    expect(getRemainingSecondsCeil(1)).toBe(1);
    expect(getRemainingSecondsCeil(0)).toBe(0);

    expect(isTimedWarningActive(5_001)).toBe(false);
    expect(isTimedWarningActive(5_000)).toBe(true);
    expect(isTimedWarningActive(1_000)).toBe(true);
    expect(isTimedWarningActive(0)).toBe(true);
  });

  it('orders multi-blank cloze cards from first blank to second blank even when second ID sorts earlier alphabetically', () => {
    const base = makeStoreWithDeck();
    const ids = ['card-z-first-blank', 'card-a-second-blank'];
    let idx = 0;
    const created = createClozeNote(
      base,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      1_000,
      'note-1',
      () => ids[idx++] ?? 'fallback'
    );
    if (!created.ok) throw new Error('cloze creation failed');

    const started = startStudySession(created.store, 'deck-1', 2_000, 's1');
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    expect(started.session.cardIds).toEqual([
      'card-z-first-blank',
      'card-a-second-blank',
    ]);
  });
});

describe('study session Task 10: undo and redo domain logic', () => {
  it('undoes and redoes answers restoring card box, nextReviewAt, and session stats', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card 1 failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card 2 failed');
    const c3 = createStandardCard(c2.store, 'deck-1', 'Q3', 'A3', 3_000, 'c3');
    if (!c3.ok) throw new Error('card 3 failed');

    // Start c1 in Box 2 and c2 in Box 3 so box transitions are distinct
    store = {
      ...c3.store,
      cards: c3.store.cards.map((card) => {
        if (card.id === 'c1') return { ...card, box: 2, nextReviewAt: 1_500 };
        if (card.id === 'c2') return { ...card, box: 3, nextReviewAt: 2_500 };
        return card;
      }),
    };

    const started = startStudySession(store, 'deck-1', 10_000, 's1', false);
    if (!started.ok) throw new Error('start failed');
    let history = createEmptyStudyHistory();

    expect(canUndoStudy(started.store, history)).toBe(false);
    expect(canRedoStudy(started.store, history)).toBe(false);

    // Answer c1 known: Box 2 -> Box 3
    const step1 = answerCurrentCard(started.store, true, 11_000);
    if (!step1.ok) throw new Error('step 1 failed');
    history = pushStudyHistoryEntry(history, step1.historyEntry, false);

    // Answer c2 unknown: Box 3 -> Box 1
    const step2 = answerCurrentCard(step1.store, false, 12_000);
    if (!step2.ok) throw new Error('step 2 failed');
    history = pushStudyHistoryEntry(history, step2.historyEntry, false);

    expect(step2.store.activeSession?.currentIndex).toBe(2);
    expect(step2.store.activeSession?.correctCount).toBe(1);
    expect(step2.store.activeSession?.wrongCount).toBe(1);
    expect(step2.store.activeSession?.boxChangedCount).toBe(2);
    expect(canUndoStudy(step2.store, history)).toBe(true);
    expect(canRedoStudy(step2.store, history)).toBe(false);

    // Undo step 2 (c2 goes back to Box 3 @ 2_500)
    const afterUndo1 = undoStudyAnswer(step2.store, history);
    expect(afterUndo1.ok).toBe(true);
    if (!afterUndo1.ok) return;

    const restoredC2 = afterUndo1.store.cards.find((c) => c.id === 'c2');
    expect(restoredC2?.box).toBe(3);
    expect(restoredC2?.nextReviewAt).toBe(2_500);
    expect(afterUndo1.store.activeSession?.currentIndex).toBe(1);
    expect(afterUndo1.store.activeSession?.correctCount).toBe(1);
    expect(afterUndo1.store.activeSession?.wrongCount).toBe(0);
    expect(afterUndo1.store.activeSession?.boxChangedCount).toBe(1);
    expect(canUndoStudy(afterUndo1.store, afterUndo1.history)).toBe(true);
    expect(canRedoStudy(afterUndo1.store, afterUndo1.history)).toBe(true);

    // Undo step 1 (c1 goes back to Box 2 @ 1_500)
    const afterUndo2 = undoStudyAnswer(afterUndo1.store, afterUndo1.history);
    expect(afterUndo2.ok).toBe(true);
    if (!afterUndo2.ok) return;

    const restoredC1 = afterUndo2.store.cards.find((c) => c.id === 'c1');
    expect(restoredC1?.box).toBe(2);
    expect(restoredC1?.nextReviewAt).toBe(1_500);
    expect(afterUndo2.store.activeSession?.currentIndex).toBe(0);
    expect(afterUndo2.store.activeSession?.correctCount).toBe(0);
    expect(afterUndo2.store.activeSession?.wrongCount).toBe(0);
    expect(afterUndo2.store.activeSession?.boxChangedCount).toBe(0);
    expect(canUndoStudy(afterUndo2.store, afterUndo2.history)).toBe(false);
    expect(canRedoStudy(afterUndo2.store, afterUndo2.history)).toBe(true);

    // Redo step 1 -> returns to index 1 and exact Box 3 @ 11_000 + 4 days
    const afterRedo1 = redoStudyAnswer(afterUndo2.store, afterUndo2.history);
    expect(afterRedo1.ok).toBe(true);
    if (!afterRedo1.ok) return;

    const redoneC1 = afterRedo1.store.cards.find((c) => c.id === 'c1');
    expect(redoneC1?.box).toBe(3);
    expect(redoneC1?.nextReviewAt).toBe(11_000 + 4 * MS_PER_DAY);
    expect(afterRedo1.store.activeSession?.currentIndex).toBe(1);
    expect(afterRedo1.store.activeSession?.correctCount).toBe(1);
    expect(afterRedo1.store.activeSession?.wrongCount).toBe(0);
    expect(afterRedo1.store.activeSession?.boxChangedCount).toBe(1);
    expect(canRedoStudy(afterRedo1.store, afterRedo1.history)).toBe(true);
  });

  it('clears previous redo branch when a new answer is recorded after undo', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card 1 failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card 2 failed');

    const started = startStudySession(c2.store, 'deck-1', 10_000, 's1', false);
    if (!started.ok) throw new Error('start failed');
    let history = createEmptyStudyHistory();

    // Box 1 unknown -> stays Box 1 (boxChanged = false)
    const step1 = answerCurrentCard(started.store, false, 11_000);
    if (!step1.ok) throw new Error('step 1 failed');
    history = pushStudyHistoryEntry(history, step1.historyEntry, false);

    const undone = undoStudyAnswer(step1.store, history);
    if (!undone.ok) throw new Error('undo failed');
    expect(canRedoStudy(undone.store, undone.history)).toBe(true);

    // Record a new answer for c1 (knewIt = true -> Box 2)
    const replacement = answerCurrentCard(undone.store, true, 12_000);
    if (!replacement.ok) throw new Error('replacement answer failed');
    const updatedHistory = pushStudyHistoryEntry(
      undone.history,
      replacement.historyEntry,
      false
    );

    expect(canRedoStudy(replacement.store, updatedHistory)).toBe(false);
    expect(redoStudyAnswer(replacement.store, updatedHistory)).toEqual({
      ok: false,
      reason: 'nothing-to-redo',
    });
    expect(replacement.store.cards.find((c) => c.id === 'c1')?.box).toBe(2);
    expect(replacement.store.activeSession?.correctCount).toBe(1);
    expect(replacement.store.activeSession?.wrongCount).toBe(0);
    expect(replacement.store.activeSession?.boxChangedCount).toBe(1);
  });

  it('disables history and rejects undo/redo in timed mode or missing session', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card 1 failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card 2 failed');

    expect(undoStudyAnswer(c2.store, createEmptyStudyHistory())).toEqual({
      ok: false,
      reason: 'no-active-session',
    });

    const timedStart = startStudySession(c2.store, 'deck-1', 5_000, 's-timed', true);
    if (!timedStart.ok) throw new Error('start failed');

    const answered = answerCurrentCard(timedStart.store, true, 6_000);
    if (!answered.ok) throw new Error('answer failed');

    const history = pushStudyHistoryEntry(
      createEmptyStudyHistory(),
      answered.historyEntry,
      true
    );
    expect(history.undoStack).toEqual([]);
    expect(canUndoStudy(answered.store, history)).toBe(false);
    expect(canRedoStudy(answered.store, history)).toBe(false);
    expect(undoStudyAnswer(answered.store, history)).toEqual({
      ok: false,
      reason: 'timed-session-disabled',
    });
    expect(redoStudyAnswer(answered.store, history)).toEqual({
      ok: false,
      reason: 'timed-session-disabled',
    });
  });

  it('prevents undo/redo after session finishes or ends early and resets history on a new session', () => {
    let store = makeStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card 1 failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card 2 failed');

    // Finish a 2-card session completely
    const s1 = startStudySession(c2.store, 'deck-1', 10_000, 's1', false);
    if (!s1.ok) throw new Error('start s1 failed');
    let history = createEmptyStudyHistory();

    const step1 = answerCurrentCard(s1.store, true, 11_000);
    if (!step1.ok) throw new Error('step 1 failed');
    history = pushStudyHistoryEntry(history, step1.historyEntry, false);
    expect(canUndoStudy(step1.store, history)).toBe(true);

    // Final card completes the session -> activeSession is now null
    const step2 = answerCurrentCard(step1.store, true, 12_000);
    if (!step2.ok) throw new Error('step 2 failed');
    expect(step2.finishedSession).not.toBeNull();
    expect(step2.store.activeSession).toBeNull();

    // Even if old history object were inspected, finished session disallows undo/redo
    expect(canUndoStudy(step2.store, history)).toBe(false);
    expect(canRedoStudy(step2.store, history)).toBe(false);
    expect(undoStudyAnswer(step2.store, history)).toEqual({
      ok: false,
      reason: 'no-active-session',
    });
    expect(redoStudyAnswer(step2.store, history)).toEqual({
      ok: false,
      reason: 'no-active-session',
    });

    // Ending early also prevents undo/redo afterwards
    const earlyStart = startStudySession(c2.store, 'deck-1', 20_000, 's2', false);
    if (!earlyStart.ok) throw new Error('start s2 failed');
    const earlyStep = answerCurrentCard(earlyStart.store, true, 21_000);
    if (!earlyStep.ok) throw new Error('early step failed');
    const earlyHistory = pushStudyHistoryEntry(
      createEmptyStudyHistory(),
      earlyStep.historyEntry,
      false
    );
    const ended = endStudySessionEarly(earlyStep.store);
    if (!ended.ok) throw new Error('end failed');
    expect(undoStudyAnswer(ended.store, earlyHistory)).toEqual({
      ok: false,
      reason: 'no-active-session',
    });

    // Pushing an entry for a new session discards prior session's undo/redo history
    const s3 = startStudySession(c2.store, 'deck-1', 30_000, 's3', false);
    if (!s3.ok) throw new Error('start s3 failed');
    const s3Step1 = answerCurrentCard(s3.store, false, 31_000);
    if (!s3Step1.ok) throw new Error('s3 step failed');
    const resetHistory = pushStudyHistoryEntry(
      history,
      s3Step1.historyEntry,
      false
    );
    expect(resetHistory.sessionId).toBe('s3');
    expect(resetHistory.undoStack).toHaveLength(1);
    expect(resetHistory.redoStack).toHaveLength(0);
  });

  it('rejects mismatched session history or missing target cards and honors testModeMinutes on undo/redo', () => {
    let store = makeStoreWithDeck();
    store = {
      ...store,
      settings: { ...store.settings, testModeMinutes: true },
    };
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('card 1 failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 2_000, 'c2');
    if (!c2.ok) throw new Error('card 2 failed');

    const started = startStudySession(c2.store, 'deck-1', 10_000, 's1', false);
    if (!started.ok) throw new Error('start failed');
    const step1 = answerCurrentCard(started.store, true, 11_000);
    if (!step1.ok) throw new Error('step 1 failed');
    const history = pushStudyHistoryEntry(
      createEmptyStudyHistory(),
      step1.historyEntry,
      false
    );

    // Minute interval applied cleanly -> Box 2 = 2 minutes
    const afterAnswerC1 = step1.store.cards.find((c) => c.id === 'c1');
    expect(afterAnswerC1?.box).toBe(2);
    expect(afterAnswerC1?.nextReviewAt).toBe(11_000 + 2 * MS_PER_MINUTE);

    // Mismatched index fails cleanly
    const badIndexStore: LeitnerStore = {
      ...step1.store,
      activeSession:
        step1.store.activeSession !== null
          ? { ...step1.store.activeSession, currentIndex: 0 }
          : null,
    };
    expect(undoStudyAnswer(badIndexStore, history)).toEqual({
      ok: false,
      reason: 'history-mismatch',
    });

    // Deleted target card fails cleanly instead of crashing
    const deletedCardStore: LeitnerStore = {
      ...step1.store,
      cards: step1.store.cards.filter((card) => card.id !== 'c1'),
    };
    expect(undoStudyAnswer(deletedCardStore, history)).toEqual({
      ok: false,
      reason: 'card-not-found',
    });

    // Valid undo -> original timestamp restored; valid redo -> exact minute timestamp restored
    const undone = undoStudyAnswer(step1.store, history);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.store.cards.find((c) => c.id === 'c1')?.nextReviewAt).toBe(
      1_000
    );

    const redone = redoStudyAnswer(undone.store, undone.history);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.store.cards.find((c) => c.id === 'c1')?.nextReviewAt).toBe(
      11_000 + 2 * MS_PER_MINUTE
    );
  });
});
