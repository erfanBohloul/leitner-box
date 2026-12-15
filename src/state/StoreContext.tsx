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
import type { LeitnerStore, Settings } from '../domain/types';

export type ActionResult =
  | { ok: true }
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

  const commitStoreUpdate = useCallback(
    (updater: (prev: LeitnerStore) => LeitnerStore) => {
      shouldPersistRef.current = true;
      setStore((prev) => {
        const next = updater(prev);
        storeRef.current = next;
        return next;
      });
    },
    []
  );

  const applyMutation = useCallback(
    (mutate: (current: LeitnerStore) => StoreMutationResult): ActionResult => {
      const outcome = mutate(storeRef.current);
      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }
      storeRef.current = outcome.store;
      shouldPersistRef.current = true;
      setStore(outcome.store);
      return { ok: true };
    },
    []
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
      commitStoreUpdate((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...patch,
        },
      }));
    },
    [commitStoreUpdate]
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
      applyMutation((current) => deleteCardAction(current, cardId)),
    [applyMutation]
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
