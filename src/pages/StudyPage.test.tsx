// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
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
