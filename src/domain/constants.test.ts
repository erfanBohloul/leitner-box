import { describe, expect, it } from 'vitest';
import {
  BOX_INTERVAL_UNITS,
  createEmptyStore,
  DEFAULT_FILTER_CRITERIA,
  DEFAULT_SETTINGS,
  LEITNER_BOXES,
  MS_PER_DAY,
  MS_PER_MINUTE,
  STORAGE_KEY,
  TIMED_CARD_DURATION_MS,
  TIMED_WARNING_THRESHOLD_MS,
} from './constants';

describe('domain constants and store defaults', () => {
  it('defines the 5-box Leitner intervals as 1, 2, 4, 8, 16', () => {
    expect(LEITNER_BOXES).toEqual([1, 2, 3, 4, 5]);
    expect(BOX_INTERVAL_UNITS[1]).toBe(1);
    expect(BOX_INTERVAL_UNITS[2]).toBe(2);
    expect(BOX_INTERVAL_UNITS[3]).toBe(4);
    expect(BOX_INTERVAL_UNITS[4]).toBe(8);
    expect(BOX_INTERVAL_UNITS[5]).toBe(16);
  });

  it('defines accurate timing constants and storage key', () => {
    expect(MS_PER_MINUTE).toBe(60_000);
    expect(MS_PER_DAY).toBe(86_400_000);
    expect(TIMED_CARD_DURATION_MS).toBe(15_000);
    expect(TIMED_WARNING_THRESHOLD_MS).toBe(5_000);
    expect(STORAGE_KEY).toBe('leitner-box:v1');
    expect(DEFAULT_SETTINGS).toEqual({
      testModeMinutes: false,
      timedModeDefault: false,
    });
  });

  it('creates an isolated empty store with fresh arrays and default settings', () => {
    const storeA = createEmptyStore();
    const storeB = createEmptyStore();

    expect(storeA).toEqual({
      version: 1,
      decks: [],
      cards: [],
      clozeNotes: [],
      activeSession: null,
      settings: DEFAULT_SETTINGS,
    });

    storeA.settings.testModeMinutes = true;
    expect(storeB.settings.testModeMinutes).toBe(false);
    expect(storeA.decks).not.toBe(storeB.decks);
    expect(storeA.cards).not.toBe(storeB.cards);
  });

  it('provides clean default dynamic filter criteria', () => {
    expect(DEFAULT_FILTER_CRITERIA).toEqual({
      searchQuery: '',
      status: 'all',
      deckId: 'all',
      box: 'all',
      kind: 'all',
    });
  });
});
