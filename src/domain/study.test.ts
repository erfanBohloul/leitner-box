import { describe, expect, it } from 'vitest';
import { createEmptyStore } from './constants';
import { createDeck, createStandardCard } from './decks';
import { getNearestUpcomingReviewAt, startStudySession } from './study';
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
