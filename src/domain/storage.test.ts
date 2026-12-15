import { describe, expect, it } from 'vitest';
import { createEmptyStore, DEFAULT_SETTINGS, STORAGE_KEY } from './constants';
import {
  loadStoreFromStorage,
  parseStoredData,
  saveStoreToStorage,
  type StorageBackend,
} from './storage';
import type { LeitnerStore } from './types';

function createMemoryStorage(initial: Record<string, string> = {}): {
  backend: StorageBackend;
  data: Record<string, string>;
} {
  const data: Record<string, string> = { ...initial };
  const backend: StorageBackend = {
    getItem(key: string): string | null {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] ?? null : null;
    },
    setItem(key: string, value: string): void {
      data[key] = value;
    },
  };
  return { backend, data };
}

function makeValidStore(): LeitnerStore {
  return {
    version: 1,
    decks: [
      { id: 'deck-1', name: 'Geography', createdAt: 1000 },
    ],
    cards: [
      {
        id: 'card-1',
        deckId: 'deck-1',
        kind: 'standard',
        question: 'Capital of Japan?',
        answer: 'Tokyo',
        box: 2,
        nextReviewAt: 2000,
        createdAt: 1100,
      },
      {
        id: 'card-2',
        deckId: 'deck-1',
        kind: 'cloze',
        question: 'The capital of France is [...].',
        answer: 'Paris',
        box: 3,
        nextReviewAt: 3000,
        createdAt: 1200,
        clozeNoteId: 'note-1',
        clozeBlankKey: 'Paris#0',
      },
    ],
    clozeNotes: [
      {
        id: 'note-1',
        deckId: 'deck-1',
        rawText: 'The capital of France is [[Paris]].',
        createdAt: 1200,
      },
    ],
    activeSession: {
      id: 'session-1',
      deckId: 'deck-1',
      cardIds: ['card-1', 'card-2'],
      currentIndex: 1,
      isTimed: true,
      startedAt: 5000,
      correctCount: 1,
      wrongCount: 0,
      boxChangedCount: 1,
      timedOutCount: 0,
    },
    settings: {
      testModeMinutes: true,
      timedModeDefault: true,
    },
  };
}

describe('storage persistence and corruption handling', () => {
  it('returns an empty store when storage is empty or whitespace', () => {
    const emptyMem = createMemoryStorage();
    const resNull = loadStoreFromStorage(emptyMem.backend);
    expect(resNull.status).toBe('empty');
    expect(resNull.warnings).toEqual([]);
    expect(resNull.store).toEqual(createEmptyStore());

    const blankMem = createMemoryStorage({ [STORAGE_KEY]: '   ' });
    const resBlank = loadStoreFromStorage(blankMem.backend);
    expect(resBlank.status).toBe('empty');
    expect(resBlank.warnings).toEqual([]);
    expect(resBlank.store).toEqual(createEmptyStore());
  });

  it('saves and restores a complete store without losing data', () => {
    const { backend } = createMemoryStorage();
    const validStore = makeValidStore();

    const saveResult = saveStoreToStorage(backend, validStore);
    expect(saveResult).toEqual({ ok: true });

    const loadResult = loadStoreFromStorage(backend);
    expect(loadResult.status).toBe('ok');
    expect(loadResult.warnings).toEqual([]);
    expect(loadResult.store).toEqual(validStore);
  });

  it('recovers safely from malformed JSON without throwing', () => {
    const { backend } = createMemoryStorage({
      [STORAGE_KEY]: '{"version": 1, "decks": [broken',
    });

    const result = loadStoreFromStorage(backend);
    expect(result.status).toBe('recovered');
    expect(result.store).toEqual(createEmptyStore());
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('recovers safely from non-object JSON or unsupported schema version', () => {
    expect(parseStoredData('null').status).toBe('recovered');
    expect(parseStoredData('[]').status).toBe('recovered');
    expect(parseStoredData('"hello"').status).toBe('recovered');
    expect(parseStoredData(JSON.stringify({ version: 99, decks: [], cards: [] })).status).toBe(
      'recovered'
    );
  });

  it('drops a card missing its box or having an invalid box while keeping valid cards', () => {
    const base = makeValidStore();
    const raw = JSON.stringify({
      ...base,
      cards: [
        base.cards[0],
        {
          id: 'bad-missing-box',
          deckId: 'deck-1',
          kind: 'standard',
          question: 'Missing box?',
          answer: 'Yes',
          nextReviewAt: 2000,
          createdAt: 1300,
        },
        {
          id: 'bad-box-range',
          deckId: 'deck-1',
          kind: 'standard',
          question: 'Box 6?',
          answer: 'Invalid',
          box: 6,
          nextReviewAt: 2000,
          createdAt: 1400,
        },
        {
          id: 'bad-empty-question',
          deckId: 'deck-1',
          kind: 'standard',
          question: '   ',
          answer: 'Non-empty',
          box: 1,
          nextReviewAt: 2000,
          createdAt: 1500,
        },
      ],
      activeSession: null,
    });

    const result = parseStoredData(raw);
    expect(result.status).toBe('recovered');
    expect(result.store.cards.map((c) => c.id)).toEqual(['card-1']);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('drops orphan cards, invalid cloze cards, and invalid sessions cleanly', () => {
    const base = makeValidStore();
    const raw = JSON.stringify({
      ...base,
      cards: [
        base.cards[0],
        {
          id: 'orphan-card',
          deckId: 'missing-deck',
          kind: 'standard',
          question: 'Q',
          answer: 'A',
          box: 1,
          nextReviewAt: 1000,
          createdAt: 1000,
        },
        {
          id: 'broken-cloze',
          deckId: 'deck-1',
          kind: 'cloze',
          question: 'Q',
          answer: 'A',
          box: 1,
          nextReviewAt: 1000,
          createdAt: 1000,
          clozeNoteId: 'missing-note',
          clozeBlankKey: 'A#0',
        },
      ],
      activeSession: {
        ...base.activeSession,
        currentIndex: 99,
      },
      settings: {
        testModeMinutes: 'not-a-boolean',
      },
    });

    const result = parseStoredData(raw);
    expect(result.status).toBe('recovered');
    expect(result.store.cards.map((c) => c.id)).toEqual(['card-1']);
    expect(result.store.activeSession).toBeNull();
    expect(result.store.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('handles storage backend read/write exceptions gracefully', () => {
    const brokenBackend: StorageBackend = {
      getItem(): string | null {
        throw new Error('Storage access denied');
      },
      setItem(): void {
        throw new Error('QuotaExceededError');
      },
    };

    const loadResult = loadStoreFromStorage(brokenBackend);
    expect(loadResult.status).toBe('recovered');
    expect(loadResult.store).toEqual(createEmptyStore());
    expect(loadResult.warnings[0]).toContain('Could not read from LocalStorage');

    const saveResult = saveStoreToStorage(brokenBackend, createEmptyStore());
    expect(saveResult.ok).toBe(false);
    if (!saveResult.ok) {
      expect(saveResult.error).toContain('Could not save to LocalStorage');
    }
  });
});
