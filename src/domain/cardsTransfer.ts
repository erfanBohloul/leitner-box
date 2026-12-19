import { isCardDue } from './leitner';
import type {
  CardKind,
  ClozeNote,
  Deck,
  Flashcard,
  LeitnerBoxNumber,
  LeitnerStore,
} from './types';
import {
  isPlainObject,
  parseClozeNote,
  parseDeck,
  parseFlashcard,
} from './validators';

export type DueStatusFilter = 'all' | 'due' | 'not-due';
export type CardKindFilter = 'all' | CardKind;
export type BoxFilter = 'all' | LeitnerBoxNumber;

/** Dynamic filter criteria evaluated against all cards without mutating source state. */
export interface CardFilterCriteria {
  searchQuery: string;
  status: DueStatusFilter;
  deckId: string | 'all';
  box: BoxFilter;
  kind: CardKindFilter;
}

export const DEFAULT_FILTER_CRITERIA: Readonly<CardFilterCriteria> = {
  searchQuery: '',
  status: 'all',
  deckId: 'all',
  box: 'all',
  kind: 'all',
};

export interface LeitnerExportPayload {
  version: 1;
  exportedAt: number;
  decks: Deck[];
  cards: Flashcard[];
  clozeNotes: ClozeNote[];
}

export type ImportJsonResult =
  | {
      ok: true;
      store: LeitnerStore;
      importedDecks: number;
      importedCards: number;
    }
  | { ok: false; error: string };

/** Filter flashcards dynamically by search query, due status, deck, box, and kind. */
export function filterCards(
  cards: readonly Flashcard[],
  criteria: CardFilterCriteria,
  now: number
): Flashcard[] {
  const query = criteria.searchQuery.trim().toLowerCase();

  return cards.filter((card) => {
    if (criteria.deckId !== 'all' && card.deckId !== criteria.deckId) {
      return false;
    }
    if (criteria.box !== 'all' && card.box !== criteria.box) {
      return false;
    }
    if (criteria.kind !== 'all' && card.kind !== criteria.kind) {
      return false;
    }

    if (criteria.status === 'due' && !isCardDue(card, now)) {
      return false;
    }
    if (criteria.status === 'not-due' && isCardDue(card, now)) {
      return false;
    }

    if (query.length > 0) {
      const matchesQuestion = card.question.toLowerCase().includes(query);
      const matchesAnswer = card.answer.toLowerCase().includes(query);
      if (!matchesQuestion && !matchesAnswer) {
        return false;
      }
    }

    return true;
  });
}

/** Check whether any filter or search query differs from defaults. */
export function hasActiveFilters(criteria: CardFilterCriteria): boolean {
  return (
    criteria.searchQuery.trim().length > 0 ||
    criteria.status !== 'all' ||
    criteria.deckId !== 'all' ||
    criteria.box !== 'all' ||
    criteria.kind !== 'all'
  );
}

/** Export decks, flashcards, and cloze notes as formatted JSON. */
export function exportStoreToJson(
  store: LeitnerStore,
  now: number = Date.now()
): string {
  const payload: LeitnerExportPayload = {
    version: 1,
    exportedAt: now,
    decks: store.decks,
    cards: store.cards,
    clozeNotes: store.clozeNotes,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Strictly validate and import decks, flashcards, and cloze notes from JSON.
 * Rejects any invalid payload completely without modifying the current store.
 */
export function importStoreFromJson(
  currentStore: LeitnerStore,
  rawJson: string
): ImportJsonResult {
  if (rawJson.trim().length === 0) {
    return { ok: false, error: 'Import file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Import file is not valid JSON.' };
  }

  if (!isPlainObject(parsed) || parsed['version'] !== 1) {
    return {
      ok: false,
      error: 'Unsupported import format (expected a version 1 Leitner export object).',
    };
  }

  const rawDecks = parsed['decks'];
  const rawCards = parsed['cards'];
  const rawNotes = parsed['clozeNotes'];

  if (!Array.isArray(rawDecks) || !Array.isArray(rawCards)) {
    return {
      ok: false,
      error: 'Import file must include valid "decks" and "cards" arrays.',
    };
  }

  if (rawNotes !== undefined && !Array.isArray(rawNotes)) {
    return {
      ok: false,
      error: 'Import file contains an invalid "clozeNotes" field.',
    };
  }

  const decks: Deck[] = [];
  const seenDeckIds = new Set<string>();
  const seenDeckNames = new Set<string>();

  for (let i = 0; i < rawDecks.length; i += 1) {
    const deck = parseDeck(rawDecks[i]);
    if (deck === null) {
      return {
        ok: false,
        error: `Invalid deck entry at index ${i}.`,
      };
    }
    if (seenDeckIds.has(deck.id)) {
      return {
        ok: false,
        error: `Duplicate deck ID "${deck.id}" in import file.`,
      };
    }
    const normalizedName = deck.name.toLowerCase();
    if (seenDeckNames.has(normalizedName)) {
      return {
        ok: false,
        error: `Duplicate deck name "${deck.name}" in import file.`,
      };
    }
    seenDeckIds.add(deck.id);
    seenDeckNames.add(normalizedName);
    decks.push(deck);
  }

  const clozeNotes: ClozeNote[] = [];
  const seenNoteIds = new Set<string>();

  if (Array.isArray(rawNotes)) {
    for (let i = 0; i < rawNotes.length; i += 1) {
      const note = parseClozeNote(rawNotes[i], seenDeckIds);
      if (note === null) {
        return {
          ok: false,
          error: `Invalid cloze note entry at index ${i}.`,
        };
      }
      if (seenNoteIds.has(note.id)) {
        return {
          ok: false,
          error: `Duplicate cloze note ID "${note.id}" in import file.`,
        };
      }
      seenNoteIds.add(note.id);
      clozeNotes.push(note);
    }
  }

  const cards: Flashcard[] = [];
  const seenCardIds = new Set<string>();

  for (let i = 0; i < rawCards.length; i += 1) {
    const card = parseFlashcard(rawCards[i], seenDeckIds, seenNoteIds);
    if (card === null) {
      return {
        ok: false,
        error: `Invalid flashcard entry at index ${i}.`,
      };
    }
    if (seenCardIds.has(card.id)) {
      return {
        ok: false,
        error: `Duplicate flashcard ID "${card.id}" in import file.`,
      };
    }
    seenCardIds.add(card.id);
    cards.push(card);
  }

  return {
    ok: true,
    importedDecks: decks.length,
    importedCards: cards.length,
    store: {
      ...currentStore,
      decks,
      cards,
      clozeNotes,
      activeSession: null,
    },
  };
}
