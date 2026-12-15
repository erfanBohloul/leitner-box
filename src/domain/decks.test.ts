import { describe, expect, it } from 'vitest';
import { createEmptyStore } from './constants';
import {
  createDeck,
  createStandardCard,
  deleteCard,
  deleteDeck,
  getDeckStats,
  renameDeck,
  updateStandardCard,
} from './decks';
import type { LeitnerStore } from './types';

function createStoreWithDeck(): LeitnerStore {
  const res = createDeck(createEmptyStore(), 'Geography', 1_000, 'deck-1');
  if (!res.ok) {
    throw new Error(`Unexpected failure creating deck: ${res.error}`);
  }
  return res.store;
}

describe('deck CRUD and cascade rules', () => {
  it('creates a deck with trimmed name and rejects empty or duplicate names', () => {
    const base = createEmptyStore();

    const emptyRes = createDeck(base, '   ', 1_000, 'd1');
    expect(emptyRes).toEqual({ ok: false, error: 'Deck name cannot be empty.' });

    const okRes = createDeck(base, '  Biology  ', 1_000, 'd1');
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    expect(okRes.deck).toEqual({ id: 'd1', name: 'Biology', createdAt: 1_000 });
    expect(okRes.store.decks).toHaveLength(1);

    const dupExact = createDeck(okRes.store, 'Biology', 2_000, 'd2');
    expect(dupExact).toEqual({
      ok: false,
      error: 'A deck with this name already exists.',
    });

    const dupCase = createDeck(okRes.store, '  biology ', 2_000, 'd2');
    expect(dupCase).toEqual({
      ok: false,
      error: 'A deck with this name already exists.',
    });
  });

  it('renames a deck while enforcing non-empty and unique names', () => {
    const res1 = createDeck(createEmptyStore(), 'Biology', 1_000, 'd1');
    if (!res1.ok) throw new Error('setup failed');
    const res2 = createDeck(res1.store, 'History', 1_100, 'd2');
    if (!res2.ok) throw new Error('setup failed');

    expect(renameDeck(res2.store, 'd1', '  ')).toEqual({
      ok: false,
      error: 'Deck name cannot be empty.',
    });
    expect(renameDeck(res2.store, 'd1', 'history')).toEqual({
      ok: false,
      error: 'A deck with this name already exists.',
    });
    expect(renameDeck(res2.store, 'missing', 'Physics')).toEqual({
      ok: false,
      error: 'Deck not found.',
    });

    const selfCaseChange = renameDeck(res2.store, 'd1', '  biology ');
    expect(selfCaseChange.ok).toBe(true);
    if (!selfCaseChange.ok) return;
    expect(selfCaseChange.store.decks[0]?.name).toBe('biology');
  });

  it('deletes a deck and cascades to its cards, cloze notes, and unfinished session', () => {
    let store = createStoreWithDeck();
    const otherDeckRes = createDeck(store, 'Math', 1_100, 'deck-2');
    if (!otherDeckRes.ok) throw new Error('setup failed');
    store = otherDeckRes.store;

    const card1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_200, 'c1');
    if (!card1.ok) throw new Error('setup failed');
    store = card1.store;

    const card2 = createStandardCard(store, 'deck-2', 'Q2', 'A2', 1_300, 'c2');
    if (!card2.ok) throw new Error('setup failed');
    store = card2.store;

    store = {
      ...store,
      clozeNotes: [
        { id: 'n1', deckId: 'deck-1', rawText: 'A [[B]]', createdAt: 1_400 },
        { id: 'n2', deckId: 'deck-2', rawText: 'C [[D]]', createdAt: 1_500 },
      ],
      activeSession: {
        id: 's1',
        deckId: 'deck-1',
        cardIds: ['c1'],
        currentIndex: 0,
        isTimed: false,
        startedAt: 1_600,
        correctCount: 0,
        wrongCount: 0,
        boxChangedCount: 0,
        timedOutCount: 0,
      },
    };

    const deleted = deleteDeck(store, 'deck-1');
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;

    expect(deleted.store.decks.map((d) => d.id)).toEqual(['deck-2']);
    expect(deleted.store.cards.map((c) => c.id)).toEqual(['c2']);
    expect(deleted.store.clozeNotes.map((n) => n.id)).toEqual(['n2']);
    expect(deleted.store.activeSession).toBeNull();
  });

  it('keeps an unfinished session from another deck when deleting a deck', () => {
    let store = createStoreWithDeck();
    const other = createDeck(store, 'Math', 1_100, 'deck-2');
    if (!other.ok) throw new Error('setup failed');
    store = other.store;

    const card2 = createStandardCard(store, 'deck-2', '2+2?', '4', 1_200, 'c2');
    if (!card2.ok) throw new Error('setup failed');
    store = {
      ...card2.store,
      activeSession: {
        id: 's2',
        deckId: 'deck-2',
        cardIds: ['c2'],
        currentIndex: 0,
        isTimed: false,
        startedAt: 1_300,
        correctCount: 0,
        wrongCount: 0,
        boxChangedCount: 0,
        timedOutCount: 0,
      },
    };

    const deleted = deleteDeck(store, 'deck-1');
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.store.activeSession?.id).toBe('s2');
  });

  it('computes total and due card counts per deck accurately', () => {
    let store = createStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Due 1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('setup failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Future', 'A2', 5_000, 'c2');
    if (!c2.ok) throw new Error('setup failed');
    store = c2.store;

    expect(getDeckStats(store.cards, 'deck-1', 2_000)).toEqual({
      totalCards: 2,
      dueCards: 1,
    });
    expect(getDeckStats(store.cards, 'deck-1', 5_000)).toEqual({
      totalCards: 2,
      dueCards: 2,
    });
  });
});

describe('standard flashcard CRUD', () => {
  it('creates cards in Box 1 immediately due and validates empty fields', () => {
    const store = createStoreWithDeck();

    expect(createStandardCard(store, 'missing', 'Q', 'A', 1_000, 'c1')).toEqual({
      ok: false,
      error: 'Deck not found.',
    });
    expect(createStandardCard(store, 'deck-1', '   ', 'A', 1_000, 'c1')).toEqual({
      ok: false,
      error: 'Question cannot be empty.',
    });
    expect(createStandardCard(store, 'deck-1', 'Q', '   ', 1_000, 'c1')).toEqual({
      ok: false,
      error: 'Answer cannot be empty.',
    });

    const created = createStandardCard(
      store,
      'deck-1',
      '  Capital of Iran?  ',
      '  Tehran  ',
      2_500,
      'c1'
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.card).toEqual({
      id: 'c1',
      deckId: 'deck-1',
      kind: 'standard',
      question: 'Capital of Iran?',
      answer: 'Tehran',
      box: 1,
      nextReviewAt: 2_500,
      createdAt: 2_500,
    });
    expect(created.store.cards).toHaveLength(1);
  });

  it('edits question and answer while preserving box and nextReviewAt', () => {
    const base = createStoreWithDeck();
    const created = createStandardCard(base, 'deck-1', 'Old Q', 'Old A', 1_000, 'c1');
    if (!created.ok) throw new Error('setup failed');

    const promotedStore: LeitnerStore = {
      ...created.store,
      cards: created.store.cards.map((card) =>
        card.id === 'c1' ? { ...card, box: 4, nextReviewAt: 99_000 } : card
      ),
    };

    expect(updateStandardCard(promotedStore, 'c1', '', 'New A')).toEqual({
      ok: false,
      error: 'Question cannot be empty.',
    });

    const updated = updateStandardCard(promotedStore, 'c1', '  New Q ', ' New A ');
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;

    expect(updated.store.cards[0]).toEqual({
      id: 'c1',
      deckId: 'deck-1',
      kind: 'standard',
      question: 'New Q',
      answer: 'New A',
      box: 4,
      nextReviewAt: 99_000,
      createdAt: 1_000,
    });
  });

  it('deletes a card and keeps an active session index consistent', () => {
    let store = createStoreWithDeck();
    const c1 = createStandardCard(store, 'deck-1', 'Q1', 'A1', 1_000, 'c1');
    if (!c1.ok) throw new Error('setup failed');
    const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', 1_100, 'c2');
    if (!c2.ok) throw new Error('setup failed');
    const c3 = createStandardCard(c2.store, 'deck-1', 'Q3', 'A3', 1_200, 'c3');
    if (!c3.ok) throw new Error('setup failed');

    store = {
      ...c3.store,
      activeSession: {
        id: 's1',
        deckId: 'deck-1',
        cardIds: ['c1', 'c2', 'c3'],
        currentIndex: 1,
        isTimed: false,
        startedAt: 2_000,
        correctCount: 1,
        wrongCount: 0,
        boxChangedCount: 1,
        timedOutCount: 0,
      },
    };

    // Deleting an already-completed card shifts currentIndex back by 1
    const afterDeleteC1 = deleteCard(store, 'c1');
    expect(afterDeleteC1.ok).toBe(true);
    if (!afterDeleteC1.ok) return;
    expect(afterDeleteC1.store.activeSession?.cardIds).toEqual(['c2', 'c3']);
    expect(afterDeleteC1.store.activeSession?.currentIndex).toBe(0);

    // Deleting the remaining cards clears activeSession when nothing remains at currentIndex
    const afterDeleteC2 = deleteCard(afterDeleteC1.store, 'c2');
    if (!afterDeleteC2.ok) throw new Error('delete failed');
    const afterDeleteC3 = deleteCard(afterDeleteC2.store, 'c3');
    if (!afterDeleteC3.ok) throw new Error('delete failed');
    expect(afterDeleteC3.store.activeSession).toBeNull();
  });
});
