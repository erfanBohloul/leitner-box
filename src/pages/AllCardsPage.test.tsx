// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from '../components/Layout';
import { exportStoreToJson } from '../domain/cardsTransfer';
import { createEmptyStore, STORAGE_KEY } from '../domain/constants';
import type { LeitnerStore } from '../domain/types';
import { StoreProvider } from '../state/StoreContext';
import { AllCardsPage } from './AllCardsPage';

function makeSeedStore(): LeitnerStore {
  const now = Date.now();
  return {
    version: 1,
    decks: [
      { id: 'd1', name: 'Web', createdAt: now - 10_000 },
      { id: 'd2', name: 'Geography', createdAt: now - 9_000 },
    ],
    clozeNotes: [],
    cards: [
      {
        id: 'c1',
        deckId: 'd1',
        kind: 'standard',
        question: 'What is HTTP?',
        answer: 'HyperText Transfer Protocol',
        box: 1,
        nextReviewAt: now - 1_000,
        createdAt: now - 1_000,
      },
      {
        id: 'c2',
        deckId: 'd1',
        kind: 'standard',
        question: 'Meaning of 404?',
        answer: 'Not Found (HTTP)',
        box: 3,
        nextReviewAt: now + 60_000,
        createdAt: now - 900,
      },
      {
        id: 'c3',
        deckId: 'd2',
        kind: 'standard',
        question: 'Capital of Japan?',
        answer: 'Tokyo',
        box: 2,
        nextReviewAt: now - 500,
        createdAt: now - 800,
      },
    ],
    activeSession: null,
    settings: {
      testModeMinutes: false,
      timedModeDefault: false,
    },
  };
}

function renderAllCards() {
  return render(
    <StoreProvider>
      <MemoryRouter initialEntries={['/cards']}>
        <Layout>
          <Routes>
            <Route path="/cards" element={<AllCardsPage />} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </StoreProvider>
  );
}

describe('AllCardsPage UI: search, filters, and JSON import/export', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('filters cards with case-insensitive search + status + deck without losing source cards on clear', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeSeedStore()));
    renderAllCards();

    expect(screen.getByText('Showing 3 of 3 cards')).toBeTruthy();

    // Case-insensitive search matches c1 (question) and c2 (answer)
    fireEvent.change(screen.getByLabelText('Search cards'), {
      target: { value: 'http' },
    });
    expect(screen.getByText('Showing 2 of 3 cards')).toBeTruthy();
    expect(screen.queryByText('Capital of Japan?')).toBeNull();

    // Combine with Due status -> only c1 remains
    fireEvent.change(screen.getByLabelText('Review status filter'), {
      target: { value: 'due' },
    });
    expect(screen.getByText('Showing 1 of 3 cards')).toBeTruthy();
    expect(screen.getByText('What is HTTP?')).toBeTruthy();

    // Clearing filters restores all 3 untouched cards
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Showing 3 of 3 cards')).toBeTruthy();
    expect(screen.getByText('Capital of Japan?')).toBeTruthy();
  });

  it('rejects an invalid JSON import without altering existing cards', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(makeSeedStore()));
    renderAllCards();

    const badFile = new File(
      [JSON.stringify({ version: 1, decks: [{ id: 'd1', name: 'Bad', createdAt: 1 }], cards: [{ id: 'c1', deckId: 'd1', kind: 'standard', question: 'Q', answer: 'A', nextReviewAt: 1, createdAt: 1 }] })],
      'invalid.json',
      { type: 'application/json' }
    );

    const fileInput = screen.getByLabelText('Import JSON file');
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Invalid flashcard entry'
      );
    });

    // Original cards remain intact
    expect(screen.getByText('Showing 3 of 3 cards')).toBeTruthy();
    expect(screen.getByText('What is HTTP?')).toBeTruthy();
  });

  it('imports a valid JSON backup file and exports JSON via Blob download', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(createEmptyStore()));
    renderAllCards();

    const exportSource = makeSeedStore();
    const validJson = exportStoreToJson(exportSource, 123_456);
    const validFile = new File([validJson], 'backup.json', {
      type: 'application/json',
    });

    const fileInput = screen.getByLabelText('Import JSON file');
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain(
        'Imported 2 deck(s) and 3 card(s).'
      );
    });
    expect(screen.getByText('Showing 3 of 3 cards')).toBeTruthy();

    // Test Export JSON download trigger cleanly (jsdom does not define URL.createObjectURL)
    const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(
      URL,
      'createObjectURL'
    );
    const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(
      URL,
      'revokeObjectURL'
    );
    const createObjectUrlMock = vi.fn(() => 'blob:mock-export');
    const revokeObjectUrlMock = vi.fn();

    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlMock,
      configurable: true,
      writable: true,
    });

    try {
      fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));

      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:mock-export');
      expect(screen.getByRole('status').textContent).toContain(
        'Exported 2 deck(s) and 3 card(s).'
      );
    } finally {
      if (originalCreateObjectUrl !== undefined) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
      if (originalRevokeObjectUrl !== undefined) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      }
    }
  });
});
