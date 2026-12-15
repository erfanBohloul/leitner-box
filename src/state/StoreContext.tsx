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
  getBrowserLocalStorage,
  loadStoreFromStorage,
  saveStoreToStorage,
  type LoadStoreResult,
} from '../domain/storage';
import type { LeitnerStore, Settings } from '../domain/types';

interface StoreContextValue {
  store: LeitnerStore;
  warnings: readonly string[];
  dismissWarnings: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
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
  const shouldPersistRef = useRef(false);

  const commitStoreUpdate = useCallback(
    (updater: (prev: LeitnerStore) => LeitnerStore) => {
      shouldPersistRef.current = true;
      setStore(updater);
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
