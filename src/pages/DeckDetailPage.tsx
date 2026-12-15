import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getDeckStats } from '../domain/decks';
import { isCardDue } from '../domain/leitner';
import { useStore } from '../state/StoreContext';
import './DeckDetailPage.css';

/** Manage standard flashcards inside a single deck. */
export function DeckDetailPage() {
  const { deckId } = useParams();
  const {
    store,
    createStandardCard,
    updateStandardCard,
    deleteCard,
  } = useStore();

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deck = store.decks.find((item) => item.id === deckId);

  if (deck === undefined) {
    return (
      <section className="card-panel">
        <div className="page-header">
          <h1 className="page-title">Deck Not Found</h1>
          <Link to="/" className="btn">
            Back to Decks
          </Link>
        </div>
        <div className="empty-state">
          <p>This deck does not exist or may have been deleted.</p>
        </div>
      </section>
    );
  }

  const now = Date.now();
  const deckCards = store.cards.filter((card) => card.deckId === deck.id);
  const stats = getDeckStats(store.cards, deck.id, now);

  function handleCreateCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deck === undefined) return;

    const result = createStandardCard(deck.id, question, answer);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }
    setQuestion('');
    setAnswer('');
    setCreateError(null);
  }

  function startEdit(cardId: string, currentQ: string, currentA: string) {
    setConfirmDeleteCardId(null);
    setDeleteError(null);
    setEditingCardId(cardId);
    setEditQuestion(currentQ);
    setEditAnswer(currentA);
    setEditError(null);
  }

  function handleEditSubmit(event: FormEvent<HTMLFormElement>, cardId: string) {
    event.preventDefault();
    const result = updateStandardCard(cardId, editQuestion, editAnswer);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    setEditingCardId(null);
    setEditQuestion('');
    setEditAnswer('');
    setEditError(null);
  }

  function handleConfirmDelete(cardId: string) {
    const result = deleteCard(cardId);
    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    setConfirmDeleteCardId(null);
    setDeleteError(null);
  }

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">{deck.name}</h1>
        <div className="deck-header-actions">
          <Link to={`/study/${deck.id}`} className="btn btn-primary">
            Study Deck
          </Link>
          <Link to="/" className="btn">
            Back to Decks
          </Link>
        </div>
      </div>

      <div className="deck-summary-bar">
        <span className="badge">
          {stats.totalCards} {stats.totalCards === 1 ? 'card' : 'cards'}
        </span>
        <span className={stats.dueCards > 0 ? 'badge badge-due' : 'badge'}>
          {stats.dueCards} due now
        </span>
      </div>

      <form className="card-form" onSubmit={handleCreateCard} noValidate>
        <h2 className="card-form-title">Add Flashcard</h2>
        <label className="field">
          <span className="field-label">Question</span>
          <textarea
            className="textarea"
            placeholder="Enter the question or prompt..."
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              if (createError !== null) {
                setCreateError(null);
              }
            }}
          />
        </label>
        <label className="field">
          <span className="field-label">Answer</span>
          <textarea
            className="textarea"
            placeholder="Enter the answer..."
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value);
              if (createError !== null) {
                setCreateError(null);
              }
            }}
          />
        </label>
        {createError !== null && (
          <p className="form-error" role="alert">
            {createError}
          </p>
        )}
        <div className="card-form-actions">
          <button type="submit" className="btn btn-primary">
            Add Flashcard
          </button>
        </div>
      </form>

      {deckCards.length === 0 ? (
        <div className="empty-state">
          <p>No flashcards in this deck yet. Add one using the form above.</p>
        </div>
      ) : (
        <div className="cards-list">
          {deckCards.map((card) => {
            const due = isCardDue(card, now);
            const isEditing = editingCardId === card.id;
            const isConfirmingDelete = confirmDeleteCardId === card.id;

            return (
              <article key={card.id} className="flashcard-item">
                <div className="flashcard-meta">
                  <div className="flashcard-badges">
                    <span className="badge badge-box">Box {card.box}</span>
                    {card.kind === 'cloze' && <span className="badge">Cloze</span>}
                    <span className={due ? 'badge badge-due' : 'badge'}>
                      {due
                        ? 'Due now'
                        : `Next: ${new Date(card.nextReviewAt).toLocaleString()}`}
                    </span>
                  </div>
                  {!isEditing && (
                    <div className="card-form-actions">
                      {card.kind === 'standard' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            startEdit(card.id, card.question, card.answer)
                          }
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          setEditingCardId(null);
                          setEditError(null);
                          setConfirmDeleteCardId(card.id);
                          setDeleteError(null);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <form
                    className="card-edit-form"
                    onSubmit={(event) => handleEditSubmit(event, card.id)}
                    noValidate
                  >
                    <label className="field">
                      <span className="field-label">Question</span>
                      <textarea
                        className="textarea"
                        value={editQuestion}
                        onChange={(event) => {
                          setEditQuestion(event.target.value);
                          if (editError !== null) {
                            setEditError(null);
                          }
                        }}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Answer</span>
                      <textarea
                        className="textarea"
                        value={editAnswer}
                        onChange={(event) => {
                          setEditAnswer(event.target.value);
                          if (editError !== null) {
                            setEditError(null);
                          }
                        }}
                      />
                    </label>
                    {editError !== null && (
                      <p className="form-error" role="alert">
                        {editError}
                      </p>
                    )}
                    <div className="card-form-actions">
                      <button type="submit" className="btn btn-primary btn-sm">
                        Save Changes
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEditingCardId(null);
                          setEditError(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flashcard-qa">
                    <div>
                      <span className="flashcard-side-label">Question</span>
                      <p className="flashcard-side-text">{card.question}</p>
                    </div>
                    <div>
                      <span className="flashcard-side-label">Answer</span>
                      <p className="flashcard-side-text">{card.answer}</p>
                    </div>
                  </div>
                )}

                {isConfirmingDelete && (
                  <div className="card-confirm-box" role="alert">
                    <span>Delete this flashcard?</span>
                    <div className="card-form-actions">
                      <button
                        type="button"
                        className="btn btn-danger-solid btn-sm"
                        onClick={() => handleConfirmDelete(card.id)}
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setConfirmDeleteCardId(null);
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
