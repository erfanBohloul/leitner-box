import { useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  DEFAULT_FILTER_CRITERIA,
  exportStoreToJson,
  filterCards,
  hasActiveFilters,
  type BoxFilter,
  type CardFilterCriteria,
  type CardKindFilter,
  type DueStatusFilter,
} from '../domain/cardsTransfer';
import { LEITNER_BOXES } from '../domain/constants';
import { isCardDue } from '../domain/leitner';
import { useStore } from '../state/StoreContext';
import { useNowOnNextDue } from '../state/useNowOnNextDue';
import './AllCardsPage.css';

interface TransferFeedback {
  kind: 'success' | 'error';
  message: string;
}

function parseDueStatusFilter(value: string): DueStatusFilter {
  if (value === 'due' || value === 'not-due') {
    return value;
  }
  return 'all';
}

function parseBoxFilter(value: string): BoxFilter {
  if (value === '1') return 1;
  if (value === '2') return 2;
  if (value === '3') return 3;
  if (value === '4') return 4;
  if (value === '5') return 5;
  return 'all';
}

function parseCardKindFilter(value: string): CardKindFilter {
  if (value === 'standard' || value === 'cloze') {
    return value;
  }
  return 'all';
}

/** Cross-deck All Cards browser with simultaneous search, dynamic filters, and JSON export/import. */
export function AllCardsPage() {
  const { store, importFromJson } = useStore();
  const [criteria, setCriteria] = useState<CardFilterCriteria>({
    ...DEFAULT_FILTER_CRITERIA,
  });
  const [feedback, setFeedback] = useState<TransferFeedback | null>(null);

  const now = useNowOnNextDue(store.cards);
  const filteredCards = filterCards(store.cards, criteria, now);
  const filtersActive = hasActiveFilters(criteria);

  const deckNameById = new Map<string, string>();
  for (const deck of store.decks) {
    deckNameById.set(deck.id, deck.name);
  }

  function handleExport() {
    const json = exportStoreToJson(store);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'leitner-box-export.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setFeedback({
      kind: 'success',
      message: `Exported ${store.decks.length} deck(s) and ${store.cards.length} card(s).`,
    });
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) {
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      setFeedback({
        kind: 'error',
        message: 'Could not read the selected file.',
      });
      return;
    }

    const result = importFromJson(text);
    if (!result.ok) {
      setFeedback({
        kind: 'error',
        message: result.error,
      });
      return;
    }

    setCriteria({ ...DEFAULT_FILTER_CRITERIA });
    setFeedback({
      kind: 'success',
      message: `Imported ${result.importedDecks} deck(s) and ${result.importedCards} card(s).`,
    });
  }

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">All Cards</h1>
        <div className="transfer-actions">
          <button type="button" className="btn" onClick={handleExport}>
            Export JSON
          </button>
          <label className="btn btn-primary file-import-label">
            <span>Import JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              className="file-import-input"
              aria-label="Import JSON file"
              onChange={(event) => {
                void handleImportFile(event);
              }}
            />
          </label>
        </div>
      </div>

      {feedback !== null && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={
            feedback.kind === 'error'
              ? 'transfer-status transfer-status-error'
              : 'transfer-status transfer-status-success'
          }
        >
          {feedback.message}
        </div>
      )}

      <div className="filters-panel">
        <label className="field filter-search-field">
          <span className="field-label">Search (Question or Answer)</span>
          <input
            type="search"
            className="input"
            placeholder="Search cards (case-insensitive for English)..."
            aria-label="Search cards"
            value={criteria.searchQuery}
            onChange={(event) =>
              setCriteria((prev) => ({
                ...prev,
                searchQuery: event.target.value,
              }))
            }
          />
        </label>

        <label className="field">
          <span className="field-label">Review Status</span>
          <select
            className="select-input"
            aria-label="Review status filter"
            value={criteria.status}
            onChange={(event) =>
              setCriteria((prev) => ({
                ...prev,
                status: parseDueStatusFilter(event.target.value),
              }))
            }
          >
            <option value="all">All</option>
            <option value="due">Due</option>
            <option value="not-due">Not Due</option>
          </select>
        </label>

        <label className="field">
          <span className="field-label">Deck</span>
          <select
            className="select-input"
            aria-label="Deck filter"
            value={criteria.deckId}
            onChange={(event) =>
              setCriteria((prev) => ({
                ...prev,
                deckId: event.target.value,
              }))
            }
          >
            <option value="all">All Decks</option>
            {store.decks.map((deck) => (
              <option key={deck.id} value={deck.id}>
                {deck.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">Box</span>
          <select
            className="select-input"
            aria-label="Box filter"
            value={String(criteria.box)}
            onChange={(event) =>
              setCriteria((prev) => ({
                ...prev,
                box: parseBoxFilter(event.target.value),
              }))
            }
          >
            <option value="all">All Boxes</option>
            {LEITNER_BOXES.map((box) => (
              <option key={box} value={String(box)}>
                Box {box}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">Card Type</span>
          <select
            className="select-input"
            aria-label="Card type filter"
            value={criteria.kind}
            onChange={(event) =>
              setCriteria((prev) => ({
                ...prev,
                kind: parseCardKindFilter(event.target.value),
              }))
            }
          >
            <option value="all">All Types</option>
            <option value="standard">Standard</option>
            <option value="cloze">Cloze</option>
          </select>
        </label>
      </div>

      <div className="results-bar">
        <span className="muted-text">
          Showing {filteredCards.length} of {store.cards.length}{' '}
          {store.cards.length === 1 ? 'card' : 'cards'}
        </span>
        {filtersActive && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCriteria({ ...DEFAULT_FILTER_CRITERIA })}
          >
            Clear Filters
          </button>
        )}
      </div>

      {store.cards.length === 0 ? (
        <div className="empty-state">
          <p>
            No flashcards yet. Create a deck or import a valid JSON file to get
            started.
          </p>
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="empty-state">
          <p>No cards match your current search or filter settings.</p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCriteria({ ...DEFAULT_FILTER_CRITERIA })}
          >
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="card-list">
          {filteredCards.map((card) => {
            const due = isCardDue(card, now);
            const deckName = deckNameById.get(card.deckId) ?? 'Unknown Deck';

            return (
              <article key={card.id} className="card-item">
                <div className="card-item-meta">
                  <div className="card-item-badges">
                    <span className="badge">{deckName}</span>
                    <span className="badge badge-box">Box {card.box}</span>
                    {card.kind === 'cloze' && (
                      <span className="badge">Cloze</span>
                    )}
                    <span className={due ? 'badge badge-due' : 'badge'}>
                      {due
                        ? 'Due now'
                        : `Next: ${new Date(card.nextReviewAt).toLocaleString()}`}
                    </span>
                  </div>
                  <Link to={`/decks/${card.deckId}`} className="btn btn-sm">
                    Open Deck
                  </Link>
                </div>

                <div className="card-qa-grid">
                  <div>
                    <span className="card-side-label">Question</span>
                    <p className="card-side-text">{card.question}</p>
                  </div>
                  <div>
                    <span className="card-side-label">Answer</span>
                    <p className="card-side-text">{card.answer}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
