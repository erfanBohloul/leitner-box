import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseClozeText } from '../domain/cloze';
import { getDeckStats } from '../domain/decks';
import { isCardDue } from '../domain/leitner';
import { useStore } from '../state/StoreContext';
import { useNowOnNextDue } from '../state/useNowOnNextDue';
import './DeckDetailPage.css';

type AddCardMode = 'standard' | 'cloze';

/** Manage standard and cloze flashcards inside a single deck. */
export function DeckDetailPage() {
  const { deckId } = useParams();
  const {
    store,
    createStandardCard,
    updateStandardCard,
    deleteCard,
    createClozeNote,
    updateClozeNote,
    deleteClozeNote,
  } = useStore();

  const [addMode, setAddMode] = useState<AddCardMode>('standard');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [clozeText, setClozeText] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [editNoteError, setEditNoteError] = useState<string | null>(null);
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(
    null
  );
  const [deleteNoteError, setDeleteNoteError] = useState<string | null>(null);

  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const deck = store.decks.find((item) => item.id === deckId);
  const deckCards =
    deck !== undefined
      ? store.cards.filter((card) => card.deckId === deck.id)
      : [];
  const now = useNowOnNextDue(deckCards);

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

  const deckClozeNotes = store.clozeNotes.filter(
    (note) => note.deckId === deck.id
  );
  const stats = getDeckStats(store.cards, deck.id, now);
  const clozePreview =
    addMode === 'cloze' && clozeText.trim().length > 0
      ? parseClozeText(clozeText)
      : null;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      setAddMode((prev) => (prev === 'standard' ? 'cloze' : 'standard'));
      setCreateError(null);
    }
  }

  function handleCreateStandard(event: FormEvent<HTMLFormElement>) {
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

  function handleCreateCloze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deck === undefined) return;

    const result = createClozeNote(deck.id, clozeText);
    if (!result.ok) {
      setCreateError(result.error);
      return;
    }
    setClozeText('');
    setCreateError(null);
  }

  function startEditStandard(
    cardId: string,
    currentQ: string,
    currentA: string
  ) {
    setConfirmDeleteCardId(null);
    setDeleteError(null);
    setEditingNoteId(null);
    setEditNoteError(null);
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

  function startEditClozeNote(noteId: string, rawText: string) {
    setEditingCardId(null);
    setEditError(null);
    setConfirmDeleteNoteId(null);
    setDeleteNoteError(null);
    setEditingNoteId(noteId);
    setEditNoteText(rawText);
    setEditNoteError(null);
  }

  function handleEditClozeSubmit(
    event: FormEvent<HTMLFormElement>,
    noteId: string
  ) {
    event.preventDefault();
    const result = updateClozeNote(noteId, editNoteText);
    if (!result.ok) {
      setEditNoteError(result.error);
      return;
    }
    setEditingNoteId(null);
    setEditNoteText('');
    setEditNoteError(null);
  }

  function handleConfirmDeleteNote(noteId: string) {
    const result = deleteClozeNote(noteId);
    if (!result.ok) {
      setDeleteNoteError(result.error);
      return;
    }
    setConfirmDeleteNoteId(null);
    setDeleteNoteError(null);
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
          <Link to={`/quiz/${deck.id}`} className="btn">
            Written Quiz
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

      <div className="card-form">
        <div className="card-item-meta">
          <h2 className="card-form-title">Add Flashcard</h2>
          <div className="card-mode-tabs" role="tablist" aria-label="Card creation mode">
            <button
              type="button"
              id="tab-standard-card"
              role="tab"
              aria-selected={addMode === 'standard'}
              aria-controls="panel-add-card"
              className={
                addMode === 'standard' ? 'btn btn-sm mode-tab-active' : 'btn btn-sm'
              }
              onKeyDown={handleTabKeyDown}
              onClick={() => {
                setAddMode('standard');
                setCreateError(null);
              }}
            >
              Standard Card
            </button>
            <button
              type="button"
              id="tab-cloze-card"
              role="tab"
              aria-selected={addMode === 'cloze'}
              aria-controls="panel-add-card"
              className={
                addMode === 'cloze' ? 'btn btn-sm mode-tab-active' : 'btn btn-sm'
              }
              onKeyDown={handleTabKeyDown}
              onClick={() => {
                setAddMode('cloze');
                setCreateError(null);
              }}
            >
              Cloze Card
            </button>
          </div>
        </div>

        <div
          id="panel-add-card"
          role="tabpanel"
          aria-labelledby={
            addMode === 'standard' ? 'tab-standard-card' : 'tab-cloze-card'
          }
        >
        {addMode === 'standard' ? (
          <form className="card-edit-form" onSubmit={handleCreateStandard} noValidate>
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
        ) : (
          <form className="card-edit-form" onSubmit={handleCreateCloze} noValidate>
            <label className="field">
              <span className="field-label">Cloze Text</span>
              <textarea
                className="textarea"
                placeholder="Example: The capital of [[France]] is [[Paris]]."
                value={clozeText}
                onChange={(event) => {
                  setClozeText(event.target.value);
                  if (createError !== null) {
                    setCreateError(null);
                  }
                }}
              />
            </label>
            <p className="muted-text" style={{ margin: 0 }}>
              Wrap each hidden answer in <code>[[...]]</code>. Each blank creates
              its own Box 1 card.
            </p>
            {clozePreview !== null && clozePreview.ok && (
              <div className="cloze-preview">
                <strong>
                  Will generate {clozePreview.blanks.length}{' '}
                  {clozePreview.blanks.length === 1 ? 'card' : 'cards'}:
                </strong>
                <div className="cloze-preview-blanks">
                  {clozePreview.blanks.map((blank) => (
                    <span key={blank.blankKey} className="badge badge-due">
                      {blank.answer}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {createError !== null && (
              <p className="form-error" role="alert">
                {createError}
              </p>
            )}
            <div className="card-form-actions">
              <button type="submit" className="btn btn-primary">
                Add Cloze Cards
              </button>
            </div>
          </form>
        )}
        </div>
      </div>

      {deckClozeNotes.length > 0 && (
        <section className="cloze-notes-section">
          <h2 className="section-heading">Cloze Notes ({deckClozeNotes.length})</h2>
          <div className="card-list">
            {deckClozeNotes.map((note) => {
              const linkedCount = deckCards.filter(
                (card) => card.kind === 'cloze' && card.clozeNoteId === note.id
              ).length;
              const isEditingThisNote = editingNoteId === note.id;
              const isConfirmingNoteDelete = confirmDeleteNoteId === note.id;

              return (
                <article key={note.id} className="card-item">
                  <div className="card-item-meta">
                    <span className="badge">
                      {linkedCount} {linkedCount === 1 ? 'blank card' : 'blank cards'}
                    </span>
                    {!isEditingThisNote && (
                      <div className="card-form-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => startEditClozeNote(note.id, note.rawText)}
                        >
                          Edit Cloze Note
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            setEditingNoteId(null);
                            setEditNoteError(null);
                            setConfirmDeleteNoteId(note.id);
                            setDeleteNoteError(null);
                          }}
                        >
                          Delete Cloze Note
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditingThisNote ? (
                    <form
                      className="card-edit-form"
                      onSubmit={(event) => handleEditClozeSubmit(event, note.id)}
                      noValidate
                    >
                      <label className="field">
                        <span className="field-label">Edit Cloze Text</span>
                        <textarea
                          className="textarea"
                          value={editNoteText}
                          onChange={(event) => {
                            setEditNoteText(event.target.value);
                            if (editNoteError !== null) {
                              setEditNoteError(null);
                            }
                          }}
                        />
                      </label>
                      <p className="muted-text" style={{ margin: 0 }}>
                        Unchanged blanks keep their Box and next review schedule.
                      </p>
                      {editNoteError !== null && (
                        <p className="form-error" role="alert">
                          {editNoteError}
                        </p>
                      )}
                      <div className="card-form-actions">
                        <button type="submit" className="btn btn-primary btn-sm">
                          Save Cloze Changes
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setEditingNoteId(null);
                            setEditNoteError(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p className="cloze-note-raw">{note.rawText}</p>
                  )}

                  {isConfirmingNoteDelete && (
                    <div className="confirm-banner" role="alert">
                      <span>
                        Delete this cloze note and all {linkedCount} generated card(s)?
                      </span>
                      <div className="card-form-actions">
                        <button
                          type="button"
                          className="btn btn-danger-solid btn-sm"
                          onClick={() => handleConfirmDeleteNote(note.id)}
                        >
                          Confirm Delete Note
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setConfirmDeleteNoteId(null);
                            setDeleteNoteError(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                      {deleteNoteError !== null && (
                        <p className="form-error">{deleteNoteError}</p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <h2 className="section-heading">Flashcards ({deckCards.length})</h2>
      {deckCards.length === 0 ? (
        <div className="empty-state">
          <p>No flashcards in this deck yet. Add one using the form above.</p>
        </div>
      ) : (
        <div className="card-list">
          {deckCards.map((card) => {
            const due = isCardDue(card, now);
            const isEditing = editingCardId === card.id;
            const isConfirmingDelete = confirmDeleteCardId === card.id;
            const parentNote =
              card.kind === 'cloze'
                ? deckClozeNotes.find((note) => note.id === card.clozeNoteId)
                : undefined;

            return (
              <article key={card.id} className="card-item">
                <div className="card-item-meta">
                  <div className="card-item-badges">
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
                      {card.kind === 'standard' ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            startEditStandard(card.id, card.question, card.answer)
                          }
                        >
                          Edit
                        </button>
                      ) : (
                        parentNote !== undefined && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              startEditClozeNote(parentNote.id, parentNote.rawText)
                            }
                          >
                            Edit Cloze
                          </button>
                        )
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
                )}

                {isConfirmingDelete && (
                  <div className="confirm-banner" role="alert">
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
