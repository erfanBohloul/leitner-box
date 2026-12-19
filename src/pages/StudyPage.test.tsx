// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import { createClozeNote } from '../domain/cloze';
import { createDeck, createStandardCard } from '../domain/decks';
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
