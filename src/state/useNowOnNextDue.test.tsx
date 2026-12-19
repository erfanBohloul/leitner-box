// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import { createDeck, createStandardCard } from '../domain/decks';
import type { LeitnerStore } from '../domain/types';
import { DecksPage } from '../pages/DecksPage';
import { StudyPage } from '../pages/StudyPage';
import { StoreProvider } from './StoreContext';

describe('useNowOnNextDue automatic due-count refresh', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('automatically updates DecksPage due count when a future card reaches nextReviewAt', () => {
    const now = Date.now();
    const deckRes = createDeck(createEmptyStore(), 'Quick Test', now, 'deck-1');
    if (!deckRes.ok) throw new Error('deck failed');
    const cardRes = createStandardCard(deckRes.store, 'deck-1', 'Q1', 'A1', now, 'c1');
    if (!cardRes.ok) throw new Error('card failed');

    const futureStore: LeitnerStore = {
      ...cardRes.store,
      cards: cardRes.store.cards.map((card) => ({
        ...card,
        nextReviewAt: now + 60_000,
      })),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(futureStore));

    render(
      <StoreProvider>
        <MemoryRouter initialEntries={['/']}>
          <Layout>
            <Routes>
              <Route path="/" element={<DecksPage />} />
            </Routes>
          </Layout>
        </MemoryRouter>
      </StoreProvider>
    );

    expect(screen.getByText('0 due')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(60_100);
    });

    expect(screen.getByText('1 due')).toBeTruthy();
  });

  it('automatically enables Start Study Session on StudyPage when nearest review arrives', () => {
    const now = Date.now();
    const deckRes = createDeck(createEmptyStore(), 'Quick Test', now, 'deck-1');
    if (!deckRes.ok) throw new Error('deck failed');
    const cardRes = createStandardCard(deckRes.store, 'deck-1', 'Q1', 'A1', now, 'c1');
    if (!cardRes.ok) throw new Error('card failed');

    const futureStore: LeitnerStore = {
      ...cardRes.store,
      cards: cardRes.store.cards.map((card) => ({
        ...card,
        nextReviewAt: now + 30_000,
      })),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(futureStore));

    render(
      <StoreProvider>
        <MemoryRouter initialEntries={['/study/deck-1']}>
          <Layout>
            <Routes>
              <Route path="/study/:deckId" element={<StudyPage />} />
            </Routes>
          </Layout>
        </MemoryRouter>
      </StoreProvider>
    );

    expect(screen.getByText(/No cards are due for review right now/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start Study Session' })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(30_100);
    });

    expect(screen.getByRole('button', { name: 'Start Study Session' })).toBeTruthy();
  });
});
