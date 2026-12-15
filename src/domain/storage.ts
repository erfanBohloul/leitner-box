import { createEmptyStore, DEFAULT_SETTINGS, STORAGE_KEY } from './constants';
import type {
  ClozeNote,
  Deck,
  Flashcard,
  LeitnerBoxNumber,
  LeitnerStore,
  Settings,
  StudySession,
} from './types';

/** Minimal storage interface matching window.localStorage for pure testability. */
export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type LoadStatus = 'empty' | 'ok' | 'recovered';

export interface LoadStoreResult {
  status: LoadStatus;
  store: LeitnerStore;
  warnings: string[];
}

export type SaveStoreResult =
  | { ok: true }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isLeitnerBoxNumber(value: unknown): value is LeitnerBoxNumber {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

function parseDeck(value: unknown): Deck | null {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = value['id'];
  const name = value['name'];
  const createdAt = value['createdAt'];

  if (!isNonEmptyString(id) || !isNonEmptyString(name) || !isFiniteNumber(createdAt)) {
    return null;
  }
  return { id, name: name.trim(), createdAt };
}

function parseClozeNote(
  value: unknown,
  validDeckIds: ReadonlySet<string>
): ClozeNote | null {
  if (!isPlainObject(value)) {
    return null;
  }
  const id = value['id'];
  const deckId = value['deckId'];
  const rawText = value['rawText'];
  const createdAt = value['createdAt'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !isNonEmptyString(rawText) ||
    !isFiniteNumber(createdAt)
  ) {
    return null;
  }
  return { id, deckId, rawText, createdAt };
}

function parseFlashcard(
  value: unknown,
  validDeckIds: ReadonlySet<string>,
  validClozeNoteIds: ReadonlySet<string>
): Flashcard | null {
  if (!isPlainObject(value)) {
    return null;
  }

  const id = value['id'];
  const deckId = value['deckId'];
  const kind = value['kind'];
  const question = value['question'];
  const answer = value['answer'];
  const box = value['box'];
  const nextReviewAt = value['nextReviewAt'];
  const createdAt = value['createdAt'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !isNonEmptyString(question) ||
    !isNonEmptyString(answer) ||
    !isLeitnerBoxNumber(box) ||
    !isFiniteNumber(nextReviewAt) ||
    !isFiniteNumber(createdAt)
  ) {
    return null;
  }

  if (kind === 'standard') {
    return {
      id,
      deckId,
      kind: 'standard',
      question,
      answer,
      box,
      nextReviewAt,
      createdAt,
    };
  }

  if (kind === 'cloze') {
    const clozeNoteId = value['clozeNoteId'];
    const clozeBlankKey = value['clozeBlankKey'];
    if (
      !isNonEmptyString(clozeNoteId) ||
      !validClozeNoteIds.has(clozeNoteId) ||
      !isNonEmptyString(clozeBlankKey)
    ) {
      return null;
    }
    return {
      id,
      deckId,
      kind: 'cloze',
      question,
      answer,
      box,
      nextReviewAt,
      createdAt,
      clozeNoteId,
      clozeBlankKey,
    };
  }

  return null;
}

function parseSettings(
  value: unknown,
  warnings: string[]
): Settings {
  if (!isPlainObject(value)) {
    warnings.push('Saved settings were missing or invalid; reset to defaults.');
    return { ...DEFAULT_SETTINGS };
  }

  const rawTestMode = value['testModeMinutes'];
  const rawTimedDefault = value['timedModeDefault'];

  const testModeMinutes =
    typeof rawTestMode === 'boolean' ? rawTestMode : DEFAULT_SETTINGS.testModeMinutes;
  const timedModeDefault =
    typeof rawTimedDefault === 'boolean' ? rawTimedDefault : DEFAULT_SETTINGS.timedModeDefault;

  if (typeof rawTestMode !== 'boolean' || typeof rawTimedDefault !== 'boolean') {
    warnings.push('Some saved settings fields were invalid; defaults were applied.');
  }

  return { testModeMinutes, timedModeDefault };
}

function parseActiveSession(
  value: unknown,
  validDeckIds: ReadonlySet<string>,
  validCardIds: ReadonlySet<string>,
  warnings: string[]
): StudySession | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!isPlainObject(value)) {
    warnings.push('Saved study session was invalid and cleared.');
    return null;
  }

  const id = value['id'];
  const deckId = value['deckId'];
  const rawCardIds = value['cardIds'];
  const currentIndex = value['currentIndex'];
  const isTimed = value['isTimed'];
  const startedAt = value['startedAt'];
  const correctCount = value['correctCount'];
  const wrongCount = value['wrongCount'];
  const boxChangedCount = value['boxChangedCount'];
  const timedOutCount = value['timedOutCount'];

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(deckId) ||
    !validDeckIds.has(deckId) ||
    !Array.isArray(rawCardIds) ||
    rawCardIds.length === 0 ||
    !isNonNegativeInt(currentIndex) ||
    currentIndex >= rawCardIds.length ||
    typeof isTimed !== 'boolean' ||
    !isFiniteNumber(startedAt) ||
    !isNonNegativeInt(correctCount) ||
    !isNonNegativeInt(wrongCount) ||
    !isNonNegativeInt(boxChangedCount) ||
    !isNonNegativeInt(timedOutCount)
  ) {
    warnings.push('Saved study session was incomplete or mismatched and cleared.');
    return null;
  }

  const cardIds: string[] = [];
  const seenCardIds = new Set<string>();
  for (const item of rawCardIds) {
    if (!isNonEmptyString(item) || !validCardIds.has(item) || seenCardIds.has(item)) {
      warnings.push('Saved study session referenced invalid cards and was cleared.');
      return null;
    }
    seenCardIds.add(item);
    cardIds.push(item);
  }

  return {
    id,
    deckId,
    cardIds,
    currentIndex,
    isTimed,
    startedAt,
    correctCount,
    wrongCount,
    boxChangedCount,
    timedOutCount,
  };
}

/**
 * Parse and validate a JSON string into a safe LeitnerStore.
 * Recovers valid records when individual entries are malformed and never throws.
 */
export function parseStoredData(raw: string): LoadStoreResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'recovered',
      store: createEmptyStore(),
      warnings: ['Saved data was malformed JSON; started with an empty store.'],
    };
  }

  if (!isPlainObject(parsed) || parsed['version'] !== 1) {
    return {
      status: 'recovered',
      store: createEmptyStore(),
      warnings: ['Saved data format was unrecognized; started with an empty store.'],
    };
  }

  const warnings: string[] = [];

  const decks: Deck[] = [];
  const seenDeckIds = new Set<string>();
  const rawDecks = parsed['decks'];
  if (!Array.isArray(rawDecks)) {
    warnings.push('Decks list was invalid; reset to empty.');
  } else {
    let invalidDecks = 0;
    for (const item of rawDecks) {
      const deck = parseDeck(item);
      if (!deck || seenDeckIds.has(deck.id)) {
        invalidDecks += 1;
        continue;
      }
      seenDeckIds.add(deck.id);
      decks.push(deck);
    }
    if (invalidDecks > 0) {
      warnings.push(`Ignored ${invalidDecks} invalid or duplicate deck record(s).`);
    }
  }

  const clozeNotes: ClozeNote[] = [];
  const seenNoteIds = new Set<string>();
  const rawNotes = parsed['clozeNotes'];
  if (rawNotes !== undefined) {
    if (!Array.isArray(rawNotes)) {
      warnings.push('Cloze notes list was invalid; reset to empty.');
    } else {
      let invalidNotes = 0;
      for (const item of rawNotes) {
        const note = parseClozeNote(item, seenDeckIds);
        if (!note || seenNoteIds.has(note.id)) {
          invalidNotes += 1;
          continue;
        }
        seenNoteIds.add(note.id);
        clozeNotes.push(note);
      }
      if (invalidNotes > 0) {
        warnings.push(`Ignored ${invalidNotes} invalid cloze note record(s).`);
      }
    }
  }

  const cards: Flashcard[] = [];
  const seenCardIds = new Set<string>();
  const rawCards = parsed['cards'];
  if (!Array.isArray(rawCards)) {
    warnings.push('Flashcards list was invalid; reset to empty.');
  } else {
    let invalidCards = 0;
    for (const item of rawCards) {
      const card = parseFlashcard(item, seenDeckIds, seenNoteIds);
      if (!card || seenCardIds.has(card.id)) {
        invalidCards += 1;
        continue;
      }
      seenCardIds.add(card.id);
      cards.push(card);
    }
    if (invalidCards > 0) {
      warnings.push(`Ignored ${invalidCards} invalid flashcard record(s).`);
    }
  }

  const settings = parseSettings(parsed['settings'], warnings);
  const activeSession = parseActiveSession(
    parsed['activeSession'],
    seenDeckIds,
    seenCardIds,
    warnings
  );

  return {
    status: warnings.length > 0 ? 'recovered' : 'ok',
    store: {
      version: 1,
      decks,
      cards,
      clozeNotes,
      activeSession,
      settings,
    },
    warnings,
  };
}

/** Load and validate the store from a StorageBackend without throwing. */
export function loadStoreFromStorage(backend: StorageBackend | null): LoadStoreResult {
  if (!backend) {
    return {
      status: 'recovered',
      store: createEmptyStore(),
      warnings: ['Browser LocalStorage is unavailable; changes will not persist across reloads.'],
    };
  }

  let raw: string | null;
  try {
    raw = backend.getItem(STORAGE_KEY);
  } catch {
    return {
      status: 'recovered',
      store: createEmptyStore(),
      warnings: ['Could not read from LocalStorage; started with an empty store.'],
    };
  }

  if (raw === null || raw.trim().length === 0) {
    return {
      status: 'empty',
      store: createEmptyStore(),
      warnings: [],
    };
  }

  return parseStoredData(raw);
}

/** Serialize and persist the store to a StorageBackend without throwing. */
export function saveStoreToStorage(
  backend: StorageBackend | null,
  store: LeitnerStore
): SaveStoreResult {
  if (!backend) {
    return {
      ok: false,
      error: 'Browser LocalStorage is unavailable.',
    };
  }

  try {
    backend.setItem(STORAGE_KEY, JSON.stringify(store));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Could not save to LocalStorage (storage may be full or restricted).',
    };
  }
}

/** Safely access window.localStorage in browser environments. */
export function getBrowserLocalStorage(): StorageBackend | null {
  try {
    if (typeof window === 'undefined') {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}
