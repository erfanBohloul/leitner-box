import type {
  CardFilterCriteria,
  LeitnerBoxNumber,
  LeitnerStore,
  Settings,
} from './types';

/** Ordered list of valid Leitner boxes for iteration and display. */
export const LEITNER_BOXES: readonly LeitnerBoxNumber[] = [1, 2, 3, 4, 5];

/** Review intervals per box in whole units (days normally, minutes in test mode). */
export const BOX_INTERVAL_UNITS: Readonly<Record<LeitnerBoxNumber, number>> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
};

export const MS_PER_MINUTE = 60_000;
export const MS_PER_DAY = 86_400_000;

/** Timed mode duration per card and visual warning window (ms). */
export const TIMED_CARD_DURATION_MS = 15_000;
export const TIMED_WARNING_THRESHOLD_MS = 5_000;

export const STORAGE_KEY = 'leitner-box:v1';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  testModeMinutes: false,
  timedModeDefault: false,
};

export const DEFAULT_FILTER_CRITERIA: Readonly<CardFilterCriteria> = {
  searchQuery: '',
  status: 'all',
  deckId: 'all',
  box: 'all',
  kind: 'all',
};

/** Create a clean, empty initial store with default settings. */
export function createEmptyStore(): LeitnerStore {
  return {
    version: 1,
    decks: [],
    cards: [],
    clozeNotes: [],
    activeSession: null,
    settings: { ...DEFAULT_SETTINGS },
  };
}
