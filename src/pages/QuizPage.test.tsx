// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Layout } from '../components/Layout';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import { createClozeNote } from '../domain/cloze';
import { createDeck, createStandardCard } from '../domain/decks';
import { loadStoreFromStorage } from '../domain/storage';
import { startStudySession } from '../domain/study';
import type { LeitnerBoxNumber, LeitnerStore } from '../domain/types';
import { StoreProvider } from '../state/StoreContext';
import { DeckDetailPage } from './DeckDetailPage';
import { DecksPage } from './DecksPage';
import { QuizPage } from './QuizPage';

function seedStore(store: LeitnerStore): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function renderQuizApp(initialRoute: string) {
  return render(
    <StoreProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Layout>
          <Routes>
            <Route path="/" element={<DecksPage />} />
            <Route path="/decks/:deckId" element={<DeckDetailPage />} />
            <Route path="/quiz/:deckId" element={<QuizPage />} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </StoreProvider>
  );
}

function createSampleQuizStore(): LeitnerStore {
  const created = 1_000;
  const d1 = createDeck(createEmptyStore(), 'World Capitals', created, 'deck-1');
  if (!d1.ok) throw new Error('deck setup failed');
  const c1 = createStandardCard(
    d1.store,
    'deck-1',
    'Capital of Japan?',
    'Tokyo',
    created,
    'c1'
  );
  if (!c1.ok) throw new Error('c1 setup failed');
  const c2 = createStandardCard(
    c1.store,
    'deck-1',
    'What is 6 * 7?',
    '42',
    created + 1_000,
    'c2'
  );
  if (!c2.ok) throw new Error('c2 setup failed');

  const futureBox: LeitnerBoxNumber = 3;
  return {
    ...c2.store,
    cards: c2.store.cards.map((card) =>
      card.id === 'c1'
        ? { ...card, box: futureBox, nextReviewAt: Date.now() + 900_000 }
        : card
    ),
  };
}

describe('QuizPage UI (Task 11: Written Quiz Mode)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts from DecksPage, trims answers, shows feedback and mistakes summary, and leaves card schedules untouched', () => {
    const initialStore = createSampleQuizStore();
    seedStore(initialStore);
    const beforeStorageRaw = window.localStorage.getItem(STORAGE_KEY);

    renderQuizApp('/');

    // Navigate via Written Quiz link on DecksPage
    fireEvent.click(screen.getByRole('link', { name: 'Written Quiz' }));
    expect(
      screen.getByRole('heading', { name: 'Written Quiz — World Capitals' })
    ).toBeTruthy();

    // Step 1: Initially shows ONLY question 1 and input; answer is hidden
    expect(screen.getByText('Question 1 of 2')).toBeTruthy();
    expect(screen.getByText('Capital of Japan?')).toBeTruthy();
    expect(screen.queryByText('Tokyo')).toBeNull();

    // Submit with leading/trailing spaces and different casing -> counts as Correct and reveals answer
    const input = screen.getByLabelText('Your Answer');
    fireEvent.change(input, { target: { value: '  tOkYo  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));

    expect(screen.getByRole('status').textContent).toContain('Correct!');
    expect(screen.getByText('tOkYo')).toBeTruthy();
    expect(screen.getByText('Tokyo')).toBeTruthy();
    expect(screen.getByText('Correct: 1')).toBeTruthy();

    // Advance to Question 2
    fireEvent.click(screen.getByRole('button', { name: 'Next Question' }));
    expect(screen.getByText('Question 2 of 2')).toBeTruthy();
    expect(screen.getByText('What is 6 * 7?')).toBeTruthy();
    expect(screen.queryByText('42')).toBeNull();

    // Submit wrong answer -> displays Incorrect and expected answer
    fireEvent.change(screen.getByLabelText('Your Answer'), {
      target: { value: ' 41 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));

    expect(screen.getByRole('status').textContent).toContain('Incorrect');
    expect(screen.getByText('41')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getByText('Wrong: 1')).toBeTruthy();

    // View Results -> final totals and detailed mistake list
    fireEvent.click(screen.getByRole('button', { name: 'View Results' }));
    expect(
      screen.getByRole('heading', {
        name: 'Written Quiz Results — World Capitals',
      })
    ).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mistakes (1)' })).toBeTruthy();
    expect(screen.getByText('What is 6 * 7?')).toBeTruthy();
    expect(screen.getByText('41')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();

    // Verify independent practice: LocalStorage and Leitner card box/nextReviewAt unchanged
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(beforeStorageRaw);
    const reloaded = loadStoreFromStorage(window.localStorage).store;
    expect(reloaded.cards).toEqual(initialStore.cards);

    // Retake Quiz resets back to Question 1
    fireEvent.click(screen.getByRole('button', { name: 'Retake Quiz' }));
    expect(screen.getByText('Question 1 of 2')).toBeTruthy();
    expect(screen.getByText('Capital of Japan?')).toBeTruthy();
  });

  it('shows empty state for a deck without cards and handles blank submissions cleanly', () => {
    const d1 = createDeck(createEmptyStore(), 'Empty', 1_000, 'deck-empty');
    if (!d1.ok) throw new Error('deck failed');
    seedStore(d1.store);
    const view = renderQuizApp('/quiz/deck-empty');
    expect(screen.getByText(/This deck has no flashcards yet/i)).toBeTruthy();
    view.unmount();

    const populated = createStandardCard(
      d1.store,
      'deck-empty',
      'What is H2O?',
      'Water',
      1_000,
      'c1'
    );
    if (!populated.ok) throw new Error('card failed');
    seedStore(populated.store);

    renderQuizApp('/quiz/deck-empty');
    // Submit whitespace-only answer -> marked wrong and recorded cleanly
    fireEvent.change(screen.getByLabelText('Your Answer'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Answer' }));
    expect(screen.getByRole('status').textContent).toContain('Incorrect');
    expect(screen.getByText('(blank)')).toBeTruthy();
    expect(screen.getByText('Water')).toBeTruthy();
  });

  it('quizzes cloze cards cleanly and leaves active Leitner study sessions untouched on early exit', () => {
    const now = 1_000;
    const d1 = createDeck(createEmptyStore(), 'Chemistry', now, 'deck-chem');
    if (!d1.ok) throw new Error('deck setup failed');
    let seq = 0;
    const cloze = createClozeNote(
      d1.store,
      'deck-chem',
      'Water boils at [[100]] C.',
      now,
      'note-1',
      () => `cloze-${++seq}`
    );
    if (!cloze.ok) throw new Error('cloze setup failed');

    const withSession = startStudySession(
      cloze.store,
      'deck-chem',
      now + 1_000,
      'active-s1',
      false
    );
    if (!withSession.ok) throw new Error('session setup failed');
    seedStore(withSession.store);
    const beforeRaw = window.localStorage.getItem(STORAGE_KEY);

    renderQuizApp('/quiz/deck-chem');
    expect(screen.getByText('Water boils at [...] C.')).toBeTruthy();
    expect(screen.queryByText('100')).toBeNull();

    // Exit quiz early without disturbing activeSession or card boxes
    fireEvent.click(screen.getByRole('link', { name: 'Exit Quiz' }));
    expect(screen.getByRole('heading', { name: 'Chemistry' })).toBeTruthy();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(beforeRaw);
    expect(loadStoreFromStorage(window.localStorage).store.activeSession).toEqual(
      withSession.session
    );
  });
});
