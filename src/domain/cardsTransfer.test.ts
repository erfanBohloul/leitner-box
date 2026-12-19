import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTER_CRITERIA,
  exportStoreToJson,
  filterCards,
  hasActiveFilters,
  importStoreFromJson,
} from './cardsTransfer';
import { createEmptyStore } from './constants';
import type { LeitnerStore } from './types';

function makeSampleStore(): LeitnerStore {
  return {
    version: 1,
    decks: [
      { id: 'd1', name: 'Web', createdAt: 1_000 },
      { id: 'd2', name: 'Geography', createdAt: 1_100 },
    ],
    clozeNotes: [
      {
        id: 'n1',
        deckId: 'd2',
        rawText: 'The capital of [[France]] is [[Paris]].',
        createdAt: 1_200,
      },
    ],
    cards: [
      {
        id: 'c1',
        deckId: 'd1',
        kind: 'standard',
        question: 'What does HTTP stand for?',
        answer: 'HyperText Transfer Protocol',
        box: 1,
        nextReviewAt: 4_000,
        createdAt: 1_000,
      },
      {
        id: 'c2',
        deckId: 'd1',
        kind: 'standard',
        question: 'Status code for Not Found?',
        answer: '404 HTTP Error',
        box: 3,
        nextReviewAt: 10_000,
        createdAt: 1_100,
      },
      {
        id: 'c3',
        deckId: 'd2',
        kind: 'cloze',
        question: 'The capital of France is [...].',
        answer: 'Paris',
        box: 2,
        nextReviewAt: 5_000,
        createdAt: 1_200,
        clozeNoteId: 'n1',
        clozeBlankKey: 'Paris#0',
      },
    ],
    activeSession: {
      id: 's1',
      deckId: 'd1',
      cardIds: ['c1'],
      currentIndex: 0,
      isTimed: false,
      startedAt: 2_000,
      correctCount: 0,
      wrongCount: 0,
      boxChangedCount: 0,
      timedOutCount: 0,
    },
    settings: {
      testModeMinutes: true,
      timedModeDefault: false,
    },
  };
}

describe('All Cards search and dynamic filtering', () => {
  it('returns all cards when criteria are default and never mutates source array', () => {
    const store = makeSampleStore();
    const originalIds = store.cards.map((c) => c.id);

    const result = filterCards(store.cards, DEFAULT_FILTER_CRITERIA, 5_000);
    expect(result.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(result).not.toBe(store.cards);
    expect(store.cards.map((c) => c.id)).toEqual(originalIds);
    expect(hasActiveFilters(DEFAULT_FILTER_CRITERIA)).toBe(false);
  });

  it('performs case-insensitive search across question or answer', () => {
    const store = makeSampleStore();

    // Matches "http" in c1 question and c2 answer regardless of case
    const matchesHttp = filterCards(
      store.cards,
      { ...DEFAULT_FILTER_CRITERIA, searchQuery: '  hTtP ' },
      5_000
    );
    expect(matchesHttp.map((c) => c.id)).toEqual(['c1', 'c2']);

    // Matches answer only
    const matchesAnswer = filterCards(
      store.cards,
      { ...DEFAULT_FILTER_CRITERIA, searchQuery: 'PARIS' },
      5_000
    );
    expect(matchesAnswer.map((c) => c.id)).toEqual(['c3']);
  });

  it('combines search with status, deck, box, and kind filters simultaneously', () => {
    const store = makeSampleStore();
    const now = 5_000; // c1 (4000) & c3 (5000) are due; c2 (10000) is not due

    expect(
      filterCards(store.cards, { ...DEFAULT_FILTER_CRITERIA, status: 'due' }, now).map(
        (c) => c.id
      )
    ).toEqual(['c1', 'c3']);

    expect(
      filterCards(
        store.cards,
        { ...DEFAULT_FILTER_CRITERIA, status: 'not-due' },
        now
      ).map((c) => c.id)
    ).toEqual(['c2']);

    // Combined: query "http" + status "due"
    expect(
      filterCards(
        store.cards,
        { ...DEFAULT_FILTER_CRITERIA, searchQuery: 'http', status: 'due' },
        now
      ).map((c) => c.id)
    ).toEqual(['c1']);

    // Combined dynamic filters: deckId + box + kind
    expect(
      filterCards(
        store.cards,
        {
          ...DEFAULT_FILTER_CRITERIA,
          deckId: 'd2',
          box: 2,
          kind: 'cloze',
        },
        now
      ).map((c) => c.id)
    ).toEqual(['c3']);

    expect(hasActiveFilters({ ...DEFAULT_FILTER_CRITERIA, box: 2 })).toBe(true);
  });
});

describe('JSON export and strict import validation', () => {
  it('round-trips decks, cards, and cloze notes while preserving settings and clearing stale sessions', () => {
    const source = makeSampleStore();
    const json = exportStoreToJson(source, 99_000);

    const targetStore: LeitnerStore = {
      ...createEmptyStore(),
      settings: { testModeMinutes: false, timedModeDefault: true },
      activeSession: source.activeSession,
    };

    const imported = importStoreFromJson(targetStore, json);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.importedDecks).toBe(2);
    expect(imported.importedCards).toBe(3);
    expect(imported.store.decks).toEqual(source.decks);
    expect(imported.store.cards).toEqual(source.cards);
    expect(imported.store.clozeNotes).toEqual(source.clozeNotes);
    expect(imported.store.settings).toEqual({
      testModeMinutes: false,
      timedModeDefault: true,
    });
    expect(imported.store.activeSession).toBeNull();
  });

  it('rejects empty, malformed, wrong-version, or non-object JSON without modifying current store', () => {
    const current = makeSampleStore();

    for (const badInput of [
      '',
      '   ',
      '{not json',
      'null',
      '[]',
      JSON.stringify({ version: 2, decks: [], cards: [] }),
      JSON.stringify({ version: 1, decks: 'bad', cards: [] }),
    ]) {
      const result = importStoreFromJson(current, badInput);
      expect(result.ok).toBe(false);
    }
  });

  it('rejects any single invalid deck, card (missing/out-of-range box), duplicate name, or orphan reference', () => {
    const current = makeSampleStore();

    const missingBox = importStoreFromJson(
      current,
      JSON.stringify({
        version: 1,
        decks: [{ id: 'd1', name: 'Deck', createdAt: 1 }],
        cards: [
          {
            id: 'c1',
            deckId: 'd1',
            kind: 'standard',
            question: 'Q',
            answer: 'A',
            nextReviewAt: 1,
            createdAt: 1,
          },
        ],
      })
    );
    expect(missingBox.ok).toBe(false);

    const badBox = importStoreFromJson(
      current,
      JSON.stringify({
        version: 1,
        decks: [{ id: 'd1', name: 'Deck', createdAt: 1 }],
        cards: [
          {
            id: 'c1',
            deckId: 'd1',
            kind: 'standard',
            question: 'Q',
            answer: 'A',
            box: 6,
            nextReviewAt: 1,
            createdAt: 1,
          },
        ],
      })
    );
    expect(badBox.ok).toBe(false);

    const orphanCard = importStoreFromJson(
      current,
      JSON.stringify({
        version: 1,
        decks: [{ id: 'd1', name: 'Deck', createdAt: 1 }],
        cards: [
          {
            id: 'c1',
            deckId: 'missing-deck',
            kind: 'standard',
            question: 'Q',
            answer: 'A',
            box: 1,
            nextReviewAt: 1,
            createdAt: 1,
          },
        ],
      })
    );
    expect(orphanCard.ok).toBe(false);

    const duplicateDeckName = importStoreFromJson(
      current,
      JSON.stringify({
        version: 1,
        decks: [
          { id: 'd1', name: 'Biology', createdAt: 1 },
          { id: 'd2', name: 'biology', createdAt: 2 },
        ],
        cards: [],
      })
    );
    expect(duplicateDeckName.ok).toBe(false);
  });
});
