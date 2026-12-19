import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getDeckStats } from '../domain/decks';
import { useStore } from '../state/StoreContext';
import { useNowOnNextDue } from '../state/useNowOnNextDue';
import './DecksPage.css';

/** Decks overview page: create, rename, delete decks and inspect card/due counts. */
export function DecksPage() {
  const { store, createDeck, renameDeck, deleteDeck } = useStore();
  const [newDeckName, setNewDeckName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingDeckId, setEditingDeckId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const now = useNowOnNextDue(store.cards);

  function handleCreateDeck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = createDeck(newDeckName);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }
    setNewDeckName('');
    setCreateError(null);
  }

  function startEditing(deckId: string, currentName: string) {
    setConfirmDeleteId(null);
    setDeleteError(null);
    setEditingDeckId(deckId);
    setEditingName(currentName);
    setEditError(null);
  }

  function handleRenameSubmit(event: FormEvent<HTMLFormElement>, deckId: string) {
    event.preventDefault();
    const result = renameDeck(deckId, editingName);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    setEditingDeckId(null);
    setEditingName('');
    setEditError(null);
  }

  function startDeleteConfirm(deckId: string) {
    setEditingDeckId(null);
    setEditError(null);
    setConfirmDeleteId(deckId);
    setDeleteError(null);
  }

  function handleConfirmDelete(deckId: string) {
    const result = deleteDeck(deckId);
    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    setConfirmDeleteId(null);
    setDeleteError(null);
  }

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">Decks</h1>
      </div>

      <div className="deck-create-section">
        <form className="deck-create-form" onSubmit={handleCreateDeck} noValidate>
          <input
            type="text"
            className="input deck-create-input"
            placeholder="New deck name (e.g., Spanish Vocabulary)"
            aria-label="New deck name"
            value={newDeckName}
            onChange={(event) => {
              setNewDeckName(event.target.value);
              if (createError !== null) {
                setCreateError(null);
              }
            }}
          />
          <button type="submit" className="btn btn-primary">
            Create Deck
          </button>
        </form>
        {createError !== null && (
          <p className="form-error" role="alert">
            {createError}
          </p>
        )}
      </div>

      {store.decks.length === 0 ? (
        <div className="empty-state">
          <p>No decks yet. Create your first deck above to start adding flashcards.</p>
        </div>
      ) : (
        <div className="deck-list">
          {store.decks.map((deck) => {
            const stats = getDeckStats(store.cards, deck.id, now);
            const isEditing = editingDeckId === deck.id;
            const isConfirmingDelete = confirmDeleteId === deck.id;

            return (
              <article key={deck.id} className="deck-item">
                {isEditing ? (
                  <div>
                    <form
                      className="deck-inline-form"
                      onSubmit={(event) => handleRenameSubmit(event, deck.id)}
                      noValidate
                    >
                      <input
                        type="text"
                        className="input"
                        aria-label={`Rename ${deck.name}`}
                        value={editingName}
                        onChange={(event) => {
                          setEditingName(event.target.value);
                          if (editError !== null) {
                            setEditError(null);
                          }
                        }}
                      />
                      <button type="submit" className="btn btn-primary btn-sm">
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEditingDeckId(null);
                          setEditError(null);
                        }}
                      >
                        Cancel
                      </button>
                    </form>
                    {editError !== null && (
                      <p className="form-error" role="alert">
                        {editError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="deck-item-main">
                    <div>
                      <h2 className="deck-item-title">{deck.name}</h2>
                      <div className="deck-stats">
                        <span className="badge">
                          {stats.totalCards} {stats.totalCards === 1 ? 'card' : 'cards'}
                        </span>
                        <span
                          className={
                            stats.dueCards > 0 ? 'badge badge-due' : 'badge'
                          }
                        >
                          {stats.dueCards} due
                        </span>
                      </div>
                    </div>
                    <div className="deck-actions">
                      <Link to={`/decks/${deck.id}`} className="btn btn-sm">
                        Manage Cards
                      </Link>
                      <Link
                        to={`/study/${deck.id}`}
                        className="btn btn-primary btn-sm"
                      >
                        Study
                      </Link>
                      <Link
                        to={`/quiz/${deck.id}`}
                        className="btn btn-sm"
                      >
                        Written Quiz
                      </Link>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => startEditing(deck.id, deck.name)}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => startDeleteConfirm(deck.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}

                {isConfirmingDelete && (
                  <div className="confirm-banner" role="alert">
                    <span>
                      Delete <strong>{deck.name}</strong> and all {stats.totalCards}{' '}
                      card(s)? This cannot be undone.
                    </span>
                    <div className="deck-actions">
                      <button
                        type="button"
                        className="btn btn-danger-solid btn-sm"
                        onClick={() => handleConfirmDelete(deck.id)}
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setDeleteError(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                    {deleteError !== null && (
                      <p className="form-error">{deleteError}</p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
