/** Allowed Leitner box numbers from Box 1 (shortest interval) to Box 5 (longest interval). */
export type LeitnerBoxNumber = 1 | 2 | 3 | 4 | 5;

/** Discriminator separating standard Q/A flashcards from generated cloze flashcards. */
export type CardKind = 'standard' | 'cloze';

/** A named collection of flashcards. */
export interface Deck {
  id: string;
  name: string;
  createdAt: number;
}

/** Source template for one or more cloze flashcards, retained so edits preserve unchanged blanks. */
export interface ClozeNote {
  id: string;
  deckId: string;
  rawText: string;
  createdAt: number;
}

/** Shared scheduling and content fields for every flashcard. */
export interface BaseFlashcard {
  id: string;
  deckId: string;
  question: string;
  answer: string;
  box: LeitnerBoxNumber;
  /** Unix epoch timestamp (ms) when this card becomes due for review. */
  nextReviewAt: number;
  createdAt: number;
}

/** A regular question-and-answer flashcard. */
export interface StandardFlashcard extends BaseFlashcard {
  kind: 'standard';
}

/** A flashcard generated from a single `[[...]]` blank inside a ClozeNote. */
export interface ClozeFlashcard extends BaseFlashcard {
  kind: 'cloze';
  clozeNoteId: string;
  /** Stable blank identifier within the note (e.g., `"Paris#0"`) for diffing edits. */
  clozeBlankKey: string;
}

/** Union of all flashcard types stored in the application. */
export type Flashcard = StandardFlashcard | ClozeFlashcard;

/** Persisted state for at most one active, unfinished study session. */
export interface StudySession {
  id: string;
  deckId: string;
  /** Due card IDs queued at session start, sorted oldest-due first. */
  cardIds: string[];
  currentIndex: number;
  isTimed: boolean;
  startedAt: number;
  correctCount: number;
  wrongCount: number;
  boxChangedCount: number;
  timedOutCount: number;
}

/** Final summary metrics displayed when a study session completes or ends early. */
export interface SessionSummary {
  deckId: string;
  isTimed: boolean;
  startedAt: number;
  endedAt: number;
  correctCount: number;
  wrongCount: number;
  boxChangedCount: number;
  timedOutCount: number;
}

/** User-configurable scheduling and study behavior preferences. */
export interface Settings {
  /** When true, Leitner intervals use minutes (1, 2, 4, 8, 16) instead of days for testing. */
  testModeMinutes: boolean;
  /** Default setting for 15-second timed mode when starting a study session. */
  timedModeDefault: boolean;
}

/** Review readiness filter options on the All Cards view. */
export type DueStatusFilter = 'all' | 'due' | 'not-due';

/** Card type filter options on the All Cards view. */
export type CardKindFilter = 'all' | CardKind;

/** Box filter options on the All Cards view. */
export type BoxFilter = 'all' | LeitnerBoxNumber;

/** Dynamic filter criteria applied as derived state over all cards. */
export interface CardFilterCriteria {
  searchQuery: string;
  status: DueStatusFilter;
  deckId: string | 'all';
  box: BoxFilter;
  kind: CardKindFilter;
}

/** Root persisted client-side store saved in LocalStorage and used for JSON backup/restore. */
export interface LeitnerStore {
  version: 1;
  decks: Deck[];
  cards: Flashcard[];
  clozeNotes: ClozeNote[];
  activeSession: StudySession | null;
  settings: Settings;
}
