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
  endStudySessionEarly as endStudySessionEarlyAction,
  startStudySession as startStudySessionAction,
  type AnswerCardOptions,
  type StartSessionResult,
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
  endStudySessionEarly: () => EndEarlyResult;
  importFromJson: (rawJson: string) => ImportActionResult;
}

const StoreContext = createContext<StoreContextValue | null>(null);

/** Provide persisted Leitner store state and safe auto-saving to all routes. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const [initialLoad] = useState<LoadStoreResult>(() =>
    loadStoreFromStorage(getBrowserLocalStorage())
  );
  const [store, setStore] = useState<LeitnerStore>(initialLoad.store);
  const [warnings, setWarnings] = useState<string[]>(initialLoad.warnings);
  const [saveError, setSaveError] = useState<string | null>(null);

  const storeRef = useRef(store);
  storeRef.current = store;
  const shouldPersistRef = useRef(false);

  const commitStore = useCallback((nextStore: LeitnerStore) => {
    storeRef.current = nextStore;
    shouldPersistRef.current = true;
    setStore(nextStore);
  }, []);

  const applyMutation = useCallback(
    (mutate: (current: LeitnerStore) => StoreMutationResult): ActionResult => {
      const outcome = mutate(storeRef.current);
      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }
      commitStore(outcome.store);
      return { ok: true };
    },
    [commitStore]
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
      }
      return result;
    },
    [commitStore]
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
      return {
        ok: true,
        summary:
          result.finishedSession !== null
            ? buildSessionSummary(result.finishedSession, now)
            : null,
      };
    },
    [commitStore]
  );

  const endStudySessionEarly = useCallback((): EndEarlyResult => {
    const now = Date.now();
    const result = endStudySessionEarlyAction(storeRef.current);
    if (!result.ok) {
      return { ok: false, error: 'No active study session to end.' };
    }
    commitStore(result.store);
    return {
      ok: true,
      summary: buildSessionSummary(result.finishedSession, now),
    };
  }, [commitStore]);

  const importFromJson = useCallback(
    (rawJson: string): ImportActionResult => {
      const result = importStoreFromJsonAction(storeRef.current, rawJson);
      if (!result.ok) {
        return result;
      }
      commitStore(result.store);
      return {
        ok: true,
        importedDecks: result.importedDecks,
        importedCards: result.importedCards,
      };
    },
    [commitStore]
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
