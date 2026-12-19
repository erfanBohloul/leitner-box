// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import { createClozeNote } from '../domain/cloze';
import { createDeck } from '../domain/decks';
import type { LeitnerStore } from '../domain/types';
import { StoreProvider } from '../state/StoreContext';
import { DeckDetailPage } from './DeckDetailPage';

function renderDeckDetail(deckId: string) {
  return render(
    <StoreProvider>
      <MemoryRouter initialEntries={[`/decks/${deckId}`]}>
        <Layout>
          <Routes>
            <Route path="/decks/:deckId" element={<DeckDetailPage />} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </StoreProvider>
  );
}

describe('DeckDetailPage UI: Cloze cards creation, smart edit, and deletion', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('creates cloze cards from [[...]] syntax, shows live preview, and rejects invalid syntax', () => {
    const deckRes = createDeck(createEmptyStore(), 'Geography', 1_000, 'deck-1');
    if (!deckRes.ok) throw new Error('setup failed');
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(deckRes.store));

    renderDeckDetail('deck-1');

    // Verify skip link and keyboard arrow navigation between Standard and Cloze tabs
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeTruthy();
    const standardTab = screen.getByRole('tab', { name: 'Standard Card' });
    fireEvent.keyDown(standardTab, { key: 'ArrowRight' });
    expect(screen.getByLabelText('Cloze Text')).toBeTruthy();

    // Reject invalid unclosed marker
    const clozeInput = screen.getByLabelText('Cloze Text');
    fireEvent.change(clozeInput, { target: { value: 'Capital [[Paris' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Cloze Cards' }));
    expect(screen.getByRole('alert').textContent).toContain('Unclosed "[["');

    // Valid cloze input shows live preview and generates 2 cards
    fireEvent.change(clozeInput, {
      target: { value: 'The capital of [[France]] is [[Paris]].' },
    });
    expect(screen.getByText('Will generate 2 cards:')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add Cloze Cards' }));

    expect(screen.getByText('The capital of [...] is ___.')).toBeTruthy();
    expect(screen.getByText('The capital of France is [...].')).toBeTruthy();
    expect(screen.getByText('2 due now')).toBeTruthy();
    expect(screen.getByText('Cloze Notes (1)')).toBeTruthy();
    expect(screen.getByText('Flashcards (2)')).toBeTruthy();
  });

  it('preserves existing card box and nextReviewAt when editing a cloze note in UI', () => {
    const now = Date.now();
    const deckRes = createDeck(createEmptyStore(), 'Geography', now, 'deck-1');
    if (!deckRes.ok) throw new Error('setup failed');
    let seq = 0;
    const clozeRes = createClozeNote(
      deckRes.store,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      now,
      'note-1',
      () => `c-${++seq}`
    );
    if (!clozeRes.ok) throw new Error('cloze setup failed');

    // France (c-1) promoted to Box 4 in the future; Paris (c-2) stays Box 1
    const futureReview = now + 86_400_000;
    const seeded: LeitnerStore = {
      ...clozeRes.store,
      cards: clozeRes.store.cards.map((card) =>
        card.id === 'c-1' ? { ...card, box: 4, nextReviewAt: futureReview } : card
      ),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));

    renderDeckDetail('deck-1');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Cloze Note' }));
    const editArea = screen.getByLabelText('Edit Cloze Text');
    fireEvent.change(editArea, {
      target: { value: 'In [[Europe]], the capital of [[France]] is Paris.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Cloze Changes' }));

    // Europe added in Box 1, Paris removed, France keeps Box 4 and future schedule
    expect(screen.getByText('In [...], the capital of ___ is Paris.')).toBeTruthy();
    expect(screen.getByText('In Europe, the capital of [...] is Paris.')).toBeTruthy();
    expect(screen.queryByText('The capital of France is [...].')).toBeNull();
    expect(screen.getByText('Box 4')).toBeTruthy();
    expect(screen.getByText('Box 1')).toBeTruthy();
    expect(screen.getByText('1 due now')).toBeTruthy();
  });

  it('deletes an entire cloze note and its cards after confirmation', () => {
    const deckRes = createDeck(createEmptyStore(), 'Geography', 1_000, 'deck-1');
    if (!deckRes.ok) throw new Error('setup failed');
    let seq = 0;
    const clozeRes = createClozeNote(
      deckRes.store,
      'deck-1',
      'The capital of [[France]] is [[Paris]].',
      1_000,
      'note-1',
      () => `c-${++seq}`
    );
    if (!clozeRes.ok) throw new Error('cloze setup failed');
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clozeRes.store));

    renderDeckDetail('deck-1');
    expect(screen.getByText('Flashcards (2)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Cloze Note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete Note' }));

    expect(screen.getByText('Flashcards (0)')).toBeTruthy();
    expect(screen.queryByText(/Cloze Notes/i)).toBeNull();
  });
});
