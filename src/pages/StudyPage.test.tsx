// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import { createClozeNote } from '../domain/cloze';
import { createDeck, createStandardCard } from '../domain/decks';
import { loadStoreFromStorage } from '../domain/storage';
import type { LeitnerStore } from '../domain/types';
import { StoreProvider } from '../state/StoreContext';
import { DecksPage } from './DecksPage';
import { StudyPage } from './StudyPage';

function seedStore(store: LeitnerStore): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function renderStudyRoute(route: string) {
  return render(
    <StoreProvider>
      <MemoryRouter initialEntries={[route]}>
        <Layout>
          <Routes>
            <Route path="/" element={<DecksPage />} />
            <Route path="/study/:deckId" element={<StudyPage />} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </StoreProvider>
  );
}

function createTwoCardStore(): LeitnerStore {
  const now = Date.now() - 10_000;
  const d1 = createDeck(createEmptyStore(), 'History', now, 'deck-1');
  if (!d1.ok) throw new Error('deck setup failed');
  const d2 = createDeck(d1.store, 'Math', now, 'deck-2');
  if (!d2.ok) throw new Error('deck setup failed');
  const c1 = createStandardCard(d2.store, 'deck-1', 'Q1', 'A1', now, 'c1');
  if (!c1.ok) throw new Error('card 1 setup failed');
  const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', now + 1_000, 'c2');
  if (!c2.ok) throw new Error('card 2 setup failed');
  const c3 = createStandardCard(c2.store, 'deck-2', '2+2?', '4', now, 'c3');
  if (!c3.ok) throw new Error('card 3 setup failed');
  return c3.store;
}

describe('StudyPage normal flow UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('blocks starting when no cards are due and displays nearest upcoming review', () => {
    const base = createEmptyStore();
    const d1 = createDeck(base, 'Future Deck', 1_000, 'deck-future');
    if (!d1.ok) throw new Error('deck setup failed');
    const c1 = createStandardCard(d1.store, 'deck-future', 'Q', 'A', 1_000, 'c1');
    if (!c1.ok) throw new Error('card setup failed');

    const futureTime = Date.now() + 3_600_000;
    const store: LeitnerStore = {
      ...c1.store,
      cards: c1.store.cards.map((card) => ({ ...card, nextReviewAt: futureTime })),
    };
    seedStore(store);

    renderStudyRoute('/study/deck-future');
    expect(screen.getByText(/No cards are due for review right now/i)).toBeTruthy();
    expect(screen.getByText(/Nearest upcoming review/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start Study Session' })).toBeNull();
  });

  it('runs a session, resumes mid-session after reload, and handles early exit', () => {
    seedStore(createTwoCardStore());
    const view = renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    expect(screen.getByText('Card 1 of 2')).toBeTruthy();
    expect(screen.getByText('Q1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    expect(screen.getByText('A1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    // Advances to card 2
    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('Q2')).toBeTruthy();

    // Reload mid-session (unmount and remount fresh StoreProvider)
    view.unmount();
    renderStudyRoute('/study/deck-1');

    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('Q2')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();

    // End session early -> summary appears and c2 stays untouched in Box 1
    fireEvent.click(screen.getByRole('button', { name: 'End Session Early' }));
    expect(screen.getByText(/Session Summary/i)).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('prevents starting a second deck while an unfinished session is active', () => {
    seedStore(createTwoCardStore());
    const view = renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    view.unmount();

    renderStudyRoute('/study/deck-2');
    expect(screen.getByRole('heading', { name: 'Unfinished Session Active' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Resume History Session/i })).toBeTruthy();
  });
});

describe('StudyPage Task 6: timed mode (15s per card)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('counts down 15s, activates 5s warning, auto-records wrong on timeout, and shows timedOutCount on summary', () => {
    seedStore(createTwoCardStore());
    renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByLabelText(/Timed Mode \(15 seconds per card\)/i));
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    const timer = screen.getByRole('timer');
    expect(timer.textContent).toContain('Time left: 15s');
    expect(timer.className).not.toContain('timer-badge-warning');

    // After 10 seconds -> 5s remaining triggers visual warning
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByRole('timer').textContent).toContain('Time left: 5s');
    expect(screen.getByRole('timer').className).toContain('timer-badge-warning');

    // After 5 more seconds -> Card 1 times out as wrong and advances to Card 2 with fresh 15s
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('Wrong: 1')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toContain('Time left: 15s');
    expect(screen.getByRole('timer').className).not.toContain('timer-badge-warning');

    // Card 2 answered correctly before timeout
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByText(/Session Summary/i)).toBeTruthy();
    expect(screen.getByText('Timed Out')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
  });

  it('uses wall-clock time across throttled browser tab switches', () => {
    seedStore(createTwoCardStore());
    renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByLabelText(/Timed Mode/i));
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    expect(screen.getByText('Card 1 of 2')).toBeTruthy();

    // Simulate background tab throttling where setInterval paused while 16s elapsed
    act(() => {
      vi.setSystemTime(Date.now() + 16_000);
      fireEvent(document, new Event('visibilitychange'));
    });

    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('Wrong: 1')).toBeTruthy();
  });

  it('prevents duplicate answers on rapid double-clicks', () => {
    seedStore(createTwoCardStore());
    renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByLabelText(/Timed Mode/i));
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));

    const knewItBtn = screen.getByRole('button', { name: 'I knew it' });
    fireEvent.click(knewItBtn);
    fireEvent.click(knewItBtn);

    // Must advance only once to Card 2 (not skip Card 2 into summary)
    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();
    expect(screen.getByText('Wrong: 0')).toBeTruthy();
  });

  it('resets the active card timer to 15s on reload and cleans up interval on unmount', () => {
    seedStore(createTwoCardStore());
    const view = renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByLabelText(/Timed Mode/i));
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    // Let 11 seconds elapse on Card 1 (down to 4s)
    act(() => {
      vi.advanceTimersByTime(11_000);
    });
    expect(screen.getByRole('timer').textContent).toContain('Time left: 4s');

    // Simulate reload mid-session -> timer resets to 15s for Card 1
    view.unmount();
    const reloadedView = renderStudyRoute('/study/deck-1');
    expect(screen.getByText('Card 1 of 2')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toContain('Time left: 15s');

    // Unmount early and advance 20s -> interval was cleaned up, no timeout recorded
    reloadedView.unmount();
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    const savedRaw = window.localStorage.getItem(STORAGE_KEY);
    expect(savedRaw).not.toBeNull();
    if (savedRaw !== null) {
      expect(savedRaw).toContain('"wrongCount":0');
      expect(savedRaw).toContain('"timedOutCount":0');
    }
  });
});

function createThreeCardHistoryStore(): {
  store: LeitnerStore;
  c1NextReviewAt: number;
  c2NextReviewAt: number;
} {
  const now = Date.now() - 20_000;
  const d1 = createDeck(createEmptyStore(), 'Biology', now, 'deck-1');
  if (!d1.ok) throw new Error('deck setup failed');
  const c1 = createStandardCard(d1.store, 'deck-1', 'Q1', 'A1', now, 'c1');
  if (!c1.ok) throw new Error('c1 setup failed');
  const c2 = createStandardCard(c1.store, 'deck-1', 'Q2', 'A2', now + 1_000, 'c2');
  if (!c2.ok) throw new Error('c2 setup failed');
  const c3 = createStandardCard(c2.store, 'deck-1', 'Q3', 'A3', now + 2_000, 'c3');
  if (!c3.ok) throw new Error('c3 setup failed');

  return {
    store: {
      ...c3.store,
      cards: c3.store.cards.map((card) =>
        card.id === 'c1' ? { ...card, box: 2 } : card
      ),
    },
    c1NextReviewAt: now,
    c2NextReviewAt: now + 1_000,
  };
}

describe('StudyPage multi-blank cloze progression', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('hides later blank answers during blank 1, then shows blank 1 answer during blank 2', () => {
    const now = Date.now() - 10_000;
    const deckRes = createDeck(createEmptyStore(), 'Geography', now, 'deck-1');
    if (!deckRes.ok) throw new Error('deck failed');
    let seq = 0;
    const clozeRes = createClozeNote(
      deckRes.store,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      now,
      'note-1',
      () => `c-${++seq}`
    );
    if (!clozeRes.ok) throw new Error('cloze failed');
    seedStore(clozeRes.store);

    renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    // Blank 1: hides both Blank 1 ([...]) and Blank 2 (___), so Paris is never leaked
    expect(screen.getByText('Card 1 of 2')).toBeTruthy();
    expect(screen.getByText('The capital of [...] is ___.')).toBeTruthy();
    expect(screen.queryByText(/Paris/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    expect(screen.getByText('France')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    // Blank 2: reveals Blank 1 (France) and hides Blank 2 ([...])
    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.getByText('The capital of France is [...].')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    expect(screen.getByText('Paris')).toBeTruthy();
  });
});

describe('StudyPage Task 10: Undo / Redo in normal sessions', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('supports multiple undo/redo steps, restores box/nextReviewAt/stats, and clears redo on new answer', () => {
    const { store, c1NextReviewAt } = createThreeCardHistoryStore();
    seedStore(store);

    renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    const undoBtn = screen.getByRole('button', { name: 'Undo' });
    const redoBtn = screen.getByRole('button', { name: 'Redo' });
    expect(undoBtn.hasAttribute('disabled')).toBe(true);
    expect(redoBtn.hasAttribute('disabled')).toBe(true);

    // Answer c1 known (Box 2 -> Box 3)
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();
    expect(undoBtn.hasAttribute('disabled')).toBe(false);
    expect(redoBtn.hasAttribute('disabled')).toBe(true);

    // Answer c2 unknown (Wrong: 1)
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: "I didn't know it" }));
    expect(screen.getByText('Card 3 of 3')).toBeTruthy();
    expect(screen.getByText('Wrong: 1')).toBeTruthy();

    // Undo c2 -> back to Card 2 (Correct: 1, Wrong: 0)
    fireEvent.click(undoBtn);
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();
    expect(screen.getByText('Wrong: 0')).toBeTruthy();
    expect(redoBtn.hasAttribute('disabled')).toBe(false);

    // Undo c1 -> back to Card 1 (Box 2, Correct: 0, Wrong: 0), persisted to LocalStorage
    fireEvent.click(undoBtn);
    expect(screen.getByText('Card 1 of 3')).toBeTruthy();
    expect(screen.getByText('Box 2')).toBeTruthy();
    expect(screen.getByText('Correct: 0')).toBeTruthy();
    expect(undoBtn.hasAttribute('disabled')).toBe(true);
    expect(redoBtn.hasAttribute('disabled')).toBe(false);

    const persistedAfterUndo = loadStoreFromStorage(window.localStorage).store;
    const restoredC1 = persistedAfterUndo.cards.find((c) => c.id === 'c1');
    expect(restoredC1?.box).toBe(2);
    expect(restoredC1?.nextReviewAt).toBe(c1NextReviewAt);

    // Redo c1 -> back to Card 2 (Correct: 1), c1 back to Box 3, c2 still in Redo stack
    fireEvent.click(redoBtn);
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();
    expect(redoBtn.hasAttribute('disabled')).toBe(false);

    const persistedAfterRedo = loadStoreFromStorage(window.localStorage).store;
    expect(persistedAfterRedo.cards.find((c) => c.id === 'c1')?.box).toBe(3);

    // Record a NEW answer on Card 2 -> clears prior Redo branch
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByText('Card 3 of 3')).toBeTruthy();
    expect(screen.getByText('Correct: 2')).toBeTruthy();
    expect(screen.getByText('Wrong: 0')).toBeTruthy();
    expect(redoBtn.hasAttribute('disabled')).toBe(true);
    expect(undoBtn.hasAttribute('disabled')).toBe(false);
  });

  it('clears undo/redo history on reload and on ending the session', () => {
    const { store } = createThreeCardHistoryStore();
    seedStore(store);

    const view = renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);

    // Reload mid-session -> history is discarded
    view.unmount();
    renderStudyRoute('/study/deck-1');
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(true);

    // Answer c2 -> Undo becomes available, then End Session Early clears history
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'End Session Early' }));
    expect(screen.getByText(/Session Summary/i)).toBeTruthy();

    // Starting another session for remaining due card c3 has no leftover Undo/Redo
    fireEvent.click(screen.getByRole('button', { name: /Study Remaining/i }));
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(true);
  });

  it('hides and disables undo/redo controls in timed mode', () => {
    seedStore(createTwoCardStore());
    renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByLabelText(/Timed Mode/i));
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByText('Card 2 of 2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();
  });

  it('allows re-answering after undo across reveal toggles and completes final summary cleanly', () => {
    const { store } = createThreeCardHistoryStore();
    seedStore(store);

    renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    // Answer c1 Wrong (Box 2 -> Box 1) -> advance to c2
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: "I didn't know it" }));
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByText('Wrong: 1')).toBeTruthy();

    // Even if user clicked Show Answer on Card 2, Undo reverts Card 1 and hides answers
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    expect(screen.getByText('A2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Card 1 of 3')).toBeTruthy();
    expect(screen.getByText('Box 2')).toBeTruthy();
    expect(screen.queryByText('A1')).toBeNull();
    expect(screen.queryByText('A2')).toBeNull();

    // Reveal c1, test Redo moves back to Card 2 unrevealed, then Undo again
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    expect(screen.getByText('A1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.queryByText('A2')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Card 1 of 3')).toBeTruthy();

    // Re-answer c1 as Known (tests double-click lock cleared cleanly after Undo!)
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();
    expect(screen.getByText('Wrong: 0')).toBeTruthy();

    // Complete c2 and final card c3 -> session ends cleanly and clears activeSession
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));
    expect(screen.getByText('Card 3 of 3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    expect(screen.getByText(/Session Summary/i)).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Redo' })).toBeNull();

    const finalStore = loadStoreFromStorage(window.localStorage).store;
    expect(finalStore.activeSession).toBeNull();
    expect(finalStore.cards.find((c) => c.id === 'c1')?.box).toBe(3);
    expect(finalStore.cards.find((c) => c.id === 'c2')?.box).toBe(2);
    expect(finalStore.cards.find((c) => c.id === 'c3')?.box).toBe(2);
  });

  it('clears both undo and redo on reload after undo, and preserves history on SPA navigation pause/resume', () => {
    const { store, c2NextReviewAt } = createThreeCardHistoryStore();
    seedStore(store);

    const view = renderStudyRoute('/study/deck-1');
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));

    // Answer c1 and c2 -> index 2 (Card 3)
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: "I didn't know it" }));

    // Undo c2 -> now BOTH Undo (c1) and Redo (c2) are enabled
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(false);

    // Navigate away inside SPA via Decks link and resume via Resume Session banner -> history preserved
    fireEvent.click(screen.getByRole('link', { name: 'Decks' }));
    expect(screen.getByRole('heading', { name: 'Decks' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Resume Session' }));
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(false);

    // Browser reload mid-session while both stacks were populated -> both clear, reverted c2 stays persisted
    view.unmount();
    renderStudyRoute('/study/deck-1');
    expect(screen.getByText('Card 2 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(true);

    const reloadedStore = loadStoreFromStorage(window.localStorage).store;
    const restoredC2 = reloadedStore.cards.find((c) => c.id === 'c2');
    expect(restoredC2?.box).toBe(1);
    expect(restoredC2?.nextReviewAt).toBe(c2NextReviewAt);
  });

  it('clears history cleanly when the active session is ended from another deck or its deck is deleted', () => {
    seedStore(createTwoCardStore());
    renderStudyRoute('/study/deck-1');

    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));

    // Interrupt by visiting Decks -> Study deck-2 (Math) -> End Active Session Early
    fireEvent.click(screen.getByRole('link', { name: 'Decks' }));
    const studyLinks = screen.getAllByRole('link', { name: 'Study' });
    const mathStudyLink = studyLinks[1];
    expect(mathStudyLink).toBeDefined();
    if (mathStudyLink !== undefined) {
      fireEvent.click(mathStudyLink);
    }

    expect(screen.getByRole('heading', { name: 'Unfinished Session Active' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End Active Session Early' }));
    expect(screen.getByText(/Study — Math/i)).toBeTruthy();

    // Navigate back to Decks -> Resume banner is gone and deck-1 starts clean with disabled Undo/Redo
    fireEvent.click(screen.getByRole('link', { name: 'Decks' }));
    expect(screen.queryByRole('link', { name: 'Resume Session' })).toBeNull();

    const freshStudyLinks = screen.getAllByRole('link', { name: 'Study' });
    const historyStudyLink = freshStudyLinks[0];
    expect(historyStudyLink).toBeDefined();
    if (historyStudyLink !== undefined) {
      fireEvent.click(historyStudyLink);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Start Study Session' }));
    expect(screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Redo' }).hasAttribute('disabled')).toBe(true);

    // Interrupt again by deleting the active deck on Decks page
    fireEvent.click(screen.getByRole('button', { name: 'Show Answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'I knew it' }));
    fireEvent.click(screen.getByRole('link', { name: 'Decks' }));

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
    const firstDeleteBtn = deleteButtons[0];
    expect(firstDeleteBtn).toBeDefined();
    if (firstDeleteBtn !== undefined) {
      fireEvent.click(firstDeleteBtn);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    expect(screen.queryByRole('link', { name: 'Resume Session' })).toBeNull();
    expect(loadStoreFromStorage(window.localStorage).store.activeSession).toBeNull();
  });
});
