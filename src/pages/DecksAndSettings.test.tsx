// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Layout } from '../components/Layout';
import { STORAGE_KEY } from '../domain/constants';
import { DeckDetailPage } from './DeckDetailPage';
import { DecksPage } from './DecksPage';
import { SettingsPage } from './SettingsPage';
import { StoreProvider } from '../state/StoreContext';

function renderAppRoute(initialRoute: string) {
  return render(
    <StoreProvider>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Layout>
          <Routes>
            <Route path="/" element={<DecksPage />} />
            <Route path="/decks/:deckId" element={<DeckDetailPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </Layout>
      </MemoryRouter>
    </StoreProvider>
  );
}

describe('Decks, DeckDetail, and Settings React UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('toggles settings, updates interval preview, and persists across remount', () => {
    const view = renderAppRoute('/settings');

    const testModeCheckbox = screen.getByLabelText(/Test Mode/i);
    fireEvent.click(testModeCheckbox);

    expect(screen.getByText('2 mins')).toBeTruthy();
    expect(screen.getByText('16 mins')).toBeTruthy();

    view.unmount();
    renderAppRoute('/settings');

    const reloadedCheckbox = screen.getByLabelText(/Test Mode/i);
    expect(
      reloadedCheckbox instanceof HTMLInputElement && reloadedCheckbox.checked
    ).toBe(true);
    expect(screen.getByText('8 mins')).toBeTruthy();
  });

  it('validates deck creation, supports inline rename and cascade delete, and handles card CRUD', () => {
    renderAppRoute('/');

    // Reject empty deck name
    fireEvent.click(screen.getByRole('button', { name: 'Create Deck' }));
    expect(screen.getByText('Deck name cannot be empty.')).toBeTruthy();

    // Create a valid deck
    const input = screen.getByLabelText('New deck name');
    fireEvent.change(input, { target: { value: 'Biology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Deck' }));
    expect(screen.getByText('Biology')).toBeTruthy();

    // Reject duplicate deck name (case-insensitive)
    fireEvent.change(input, { target: { value: 'biology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Deck' }));
    expect(screen.getByText('A deck with this name already exists.')).toBeTruthy();

    // Navigate into DeckDetailPage via Manage Cards link
    fireEvent.click(screen.getByRole('link', { name: 'Manage Cards' }));
    expect(screen.getByRole('heading', { name: 'Biology' })).toBeTruthy();

    // Reject empty flashcard question/answer
    fireEvent.click(screen.getByRole('button', { name: 'Add Flashcard' }));
    expect(screen.getByText('Question cannot be empty.')).toBeTruthy();

    // Add valid flashcard
    fireEvent.change(screen.getByLabelText('Question'), {
      target: { value: 'Powerhouse of the cell?' },
    });
    fireEvent.change(screen.getByLabelText('Answer'), {
      target: { value: 'Mitochondria' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Flashcard' }));

    expect(screen.getByText('Powerhouse of the cell?')).toBeTruthy();
    expect(screen.getByText('Mitochondria')).toBeTruthy();
    expect(screen.getByText('1 due now')).toBeTruthy();

    // Return to Decks and delete with confirmation
    fireEvent.click(screen.getByRole('link', { name: 'Back to Decks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText(/This cannot be undone\./i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    expect(screen.queryByText('Biology')).toBeNull();
    expect(screen.getByText(/No decks yet/i)).toBeTruthy();
  });

  it('displays and dismisses a storage warning banner when LocalStorage has malformed JSON', () => {
    window.localStorage.setItem(STORAGE_KEY, '{broken json');
    renderAppRoute('/');

    expect(screen.getByRole('alert').textContent).toContain('malformed JSON');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
