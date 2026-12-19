import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  importStoreFromJson as importStoreFromJsonAction,
} from '../domain/cardsTransfer';
import {
  createClozeNote as createClozeNoteAction,
  deleteClozeNote as deleteClozeNoteAction,
  deleteSingleClozeCard as deleteSingleClozeCardAction,
  updateClozeNote as updateClozeNoteAction,
} from '../domain/cloze';
import {
  createDeck as createDeckAction,
  createStandardCard as createStandardCardAction,
  deleteCard as deleteCardAction,
  deleteDeck as deleteDeckAction,
  renameDeck as renameDeckAction,
  updateStandardCard as updateStandardCardAction,
  type StoreMutationResult,
} from '../domain/decks';
import {
  getBrowserLocalStorage,
  loadStoreFromStorage,
  saveStoreToStorage,
  type LoadStoreResult,
} from '../domain/storage';
import {
  answerCurrentCard as answerCurrentCardAction,
  buildSessionSummary,
  canRedoStudy,
  canUndoStudy,
  createEmptyStudyHistory,
  endStudySessionEarly as endStudySessionEarlyAction,
  pushStudyHistoryEntry,
  redoStudyAnswer as redoStudyAnswerAction,
  startStudySession as startStudySessionAction,
  undoStudyAnswer as undoStudyAnswerAction,
  type AnswerCardOptions,
  type StartSessionResult,
  type StudyHistoryState,
  type UndoRedoErrorReason,
  type UndoRedoResult,
} from '../domain/study';
import type { LeitnerStore, SessionSummary, Settings } from '../domain/types';

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string };

export type AnswerResult =
  | { ok: true; summary: SessionSummary | null }
  | { ok: false; error: string };

export type EndEarlyResult =
  | { ok: true; summary: SessionSummary }
  | { ok: false; error: string };

export type ImportActionResult =
  | { ok: true; importedDecks: number; importedCards: number }
  | { ok: false; error: string };

interface StoreContextValue {
  store: LeitnerStore;
  warnings: readonly string[];
  dismissWarnings: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
  createDeck: (name: string) => ActionResult;
  renameDeck: (deckId: string, newName: string) => ActionResult;
  deleteDeck: (deckId: string) => ActionResult;
  createStandardCard: (
    deckId: string,
    question: string,
    answer: string
  ) => ActionResult;
  updateStandardCard: (
    cardId: string,
    question: string,
    answer: string
  ) => ActionResult;
  deleteCard: (cardId: string) => ActionResult;
  createClozeNote: (deckId: string, rawText: string) => ActionResult;
  updateClozeNote: (clozeNoteId: string, rawText: string) => ActionResult;
  deleteClozeNote: (clozeNoteId: string) => ActionResult;
  startStudySession: (deckId: string, isTimed?: boolean) => StartSessionResult;
  answerCurrentCard: (
    knewIt: boolean,
    options?: AnswerCardOptions
  ) => AnswerResult;
  undoStudyAnswer: () => ActionResult;
  redoStudyAnswer: () => ActionResult;
  canUndo: boolean;
  canRedo: boolean;
  endStudySessionEarly: () => EndEarlyResult;
  importFromJson: (rawJson: string) => ImportActionResult;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function formatUndoRedoError(reason: UndoRedoErrorReason): string {
  switch (reason) {
    case 'no-active-session':
      return 'No active study session.';
    case 'timed-session-disabled':
      return 'Undo and redo are disabled in timed mode.';
    case 'nothing-to-undo':
      return 'Nothing to undo.';
    case 'nothing-to-redo':
      return 'Nothing to redo.';
    case 'history-mismatch':
      return 'Session history is no longer aligned with the active card.';
    case 'card-not-found':
      return 'The card for this history step no longer exists.';
  }
}

/** Provide persisted Leitner store state and safe auto-saving to all routes. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [initialLoad] = useState<LoadStoreResult>(() =>
    loadStoreFromStorage(getBrowserLocalStorage())
  );
  const [store, setStore] = useState<LeitnerStore>(initialLoad.store);
  const [studyHistory, setStudyHistory] = useState<StudyHistoryState>(() =>
    createEmptyStudyHistory()
  );
  const [warnings, setWarnings] = useState<string[]>(initialLoad.warnings);
  const [saveError, setSaveError] = useState<string | null>(null);

  const storeRef = useRef(store);
  storeRef.current = store;
  const studyHistoryRef = useRef(studyHistory);
  studyHistoryRef.current = studyHistory;
  const shouldPersistRef = useRef(false);

  const commitStore = useCallback((nextStore: LeitnerStore) => {
    storeRef.current = nextStore;
    shouldPersistRef.current = true;
    setStore(nextStore);
  }, []);

  const commitStudyHistory = useCallback((nextHistory: StudyHistoryState) => {
    studyHistoryRef.current = nextHistory;
    setStudyHistory(nextHistory);
  }, []);

  const applyMutation = useCallback(
    (mutate: (current: LeitnerStore) => StoreMutationResult): ActionResult => {
      const prevSession = storeRef.current.activeSession;
      const outcome = mutate(storeRef.current);
      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }
      commitStore(outcome.store);
      const nextSession = outcome.store.activeSession;
      if (
        prevSession !== nextSession &&
        (nextSession === null ||
          prevSession === null ||
          nextSession.id !== prevSession.id ||
          nextSession.currentIndex !== prevSession.currentIndex ||
          !arraysEqual(prevSession.cardIds, nextSession.cardIds))
      ) {
        commitStudyHistory(createEmptyStudyHistory());
      }
      return { ok: true };
    },
    [commitStore, commitStudyHistory]
  );

  useEffect(() => {
    if (!shouldPersistRef.current) {
      return;
    }
    const result = saveStoreToStorage(getBrowserLocalStorage(), store);
    if (!result.ok) {
      setSaveError(result.error);
    } else {
      setSaveError(null);
    }
  }, [store]);

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      shouldPersistRef.current = true;
      setStore((prev) => {
        const next: LeitnerStore = {
          ...prev,
          settings: {
            ...prev.settings,
            ...patch,
          },
        };
        storeRef.current = next;
        return next;
      });
    },
    []
  );

  const createDeck = useCallback(
    (name: string) => applyMutation((current) => createDeckAction(current, name)),
    [applyMutation]
  );

  const renameDeck = useCallback(
    (deckId: string, newName: string) =>
      applyMutation((current) => renameDeckAction(current, deckId, newName)),
    [applyMutation]
  );

  const deleteDeck = useCallback(
    (deckId: string) =>
      applyMutation((current) => deleteDeckAction(current, deckId)),
    [applyMutation]
  );

  const createStandardCard = useCallback(
    (deckId: string, question: string, answer: string) =>
      applyMutation((current) =>
        createStandardCardAction(current, deckId, question, answer)
      ),
    [applyMutation]
  );

  const updateStandardCard = useCallback(
    (cardId: string, question: string, answer: string) =>
      applyMutation((current) =>
        updateStandardCardAction(current, cardId, question, answer)
      ),
    [applyMutation]
  );

  const deleteCard = useCallback(
    (cardId: string) =>
      applyMutation((current) => {
        const target = current.cards.find((card) => card.id === cardId);
        if (target?.kind === 'cloze') {
          return deleteSingleClozeCardAction(current, cardId);
        }
        return deleteCardAction(current, cardId);
      }),
    [applyMutation]
  );

  const createClozeNote = useCallback(
    (deckId: string, rawText: string) =>
      applyMutation((current) =>
        createClozeNoteAction(current, deckId, rawText)
      ),
    [applyMutation]
  );

  const updateClozeNote = useCallback(
    (clozeNoteId: string, rawText: string) =>
      applyMutation((current) =>
        updateClozeNoteAction(current, clozeNoteId, rawText)
      ),
    [applyMutation]
  );

  const deleteClozeNote = useCallback(
    (clozeNoteId: string) =>
      applyMutation((current) => deleteClozeNoteAction(current, clozeNoteId)),
    [applyMutation]
  );

  const startStudySession = useCallback(
    (deckId: string, isTimed?: boolean): StartSessionResult => {
      const result = startStudySessionAction(
        storeRef.current,
        deckId,
        Date.now(),
        undefined,
        isTimed
      );
      if (result.ok) {
        commitStore(result.store);
        commitStudyHistory(createEmptyStudyHistory());
      }
      return result;
    },
    [commitStore, commitStudyHistory]
  );

  const answerCurrentCard = useCallback(
    (knewIt: boolean, options?: AnswerCardOptions): AnswerResult => {
      const now = Date.now();
      const result = answerCurrentCardAction(
        storeRef.current,
        knewIt,
        now,
        options
      );
      if (!result.ok) {
        return {
          ok: false,
          error:
            result.reason === 'stale-card'
              ? 'This card was already submitted.'
              : 'Could not record answer for the active card.',
        };
      }
      commitStore(result.store);
      if (
        result.finishedSession !== null ||
        result.store.activeSession === null ||
        result.store.activeSession.isTimed
      ) {
        commitStudyHistory(createEmptyStudyHistory());
      } else {
        commitStudyHistory(
          pushStudyHistoryEntry(
            studyHistoryRef.current,
            result.historyEntry,
            false
          )
        );
      }
      return {
        ok: true,
        summary:
          result.finishedSession !== null
            ? buildSessionSummary(result.finishedSession, now)
            : null,
      };
    },
    [commitStore, commitStudyHistory]
  );

  const runHistoryTransition = useCallback(
    (
      action: (
        currentStore: LeitnerStore,
        currentHistory: StudyHistoryState
      ) => UndoRedoResult
    ): ActionResult => {
      const result = action(storeRef.current, studyHistoryRef.current);
      if (!result.ok) {
        return { ok: false, error: formatUndoRedoError(result.reason) };
      }
      commitStore(result.store);
      commitStudyHistory(result.history);
      return { ok: true };
    },
    [commitStore, commitStudyHistory]
  );

  const undoStudyAnswer = useCallback(
    () => runHistoryTransition(undoStudyAnswerAction),
    [runHistoryTransition]
  );

  const redoStudyAnswer = useCallback(
    () => runHistoryTransition(redoStudyAnswerAction),
    [runHistoryTransition]
  );

  const endStudySessionEarly = useCallback((): EndEarlyResult => {
    const now = Date.now();
    const result = endStudySessionEarlyAction(storeRef.current);
    if (!result.ok) {
      return { ok: false, error: 'No active study session to end.' };
    }
    commitStore(result.store);
    commitStudyHistory(createEmptyStudyHistory());
    return {
      ok: true,
      summary: buildSessionSummary(result.finishedSession, now),
    };
  }, [commitStore, commitStudyHistory]);

  const importFromJson = useCallback(
    (rawJson: string): ImportActionResult => {
      const result = importStoreFromJsonAction(storeRef.current, rawJson);
      if (!result.ok) {
        return result;
      }
      commitStore(result.store);
      commitStudyHistory(createEmptyStudyHistory());
      return {
        ok: true,
        importedDecks: result.importedDecks,
        importedCards: result.importedCards,
      };
    },
    [commitStore, commitStudyHistory]
  );

  const dismissWarnings = useCallback(() => {
    setWarnings([]);
    setSaveError(null);
  }, []);

  const combinedWarnings =
    saveError !== null ? [...warnings, saveError] : warnings;

  return (
    <StoreContext.Provider
      value={{
        store,
        warnings: combinedWarnings,
        dismissWarnings,
        updateSettings,
        createDeck,
        renameDeck,
        deleteDeck,
        createStandardCard,
        updateStandardCard,
        deleteCard,
        createClozeNote,
        updateClozeNote,
        deleteClozeNote,
        startStudySession,
        answerCurrentCard,
        undoStudyAnswer,
        redoStudyAnswer,
        canUndo: canUndoStudy(store, studyHistory),
        canRedo: canRedoStudy(store, studyHistory),
        endStudySessionEarly,
        importFromJson,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

/** Read the persisted Leitner store and actions from StoreProvider. */
export function useStore(): StoreContextValue {
  const context = useContext(StoreContext);
  if (context === null) {
    throw new Error('useStore must be used inside StoreProvider.');
  }
  return context;
}
