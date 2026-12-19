import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { TIMED_CARD_DURATION_MS } from '../domain/constants';
import { getDueCardsSorted } from '../domain/leitner';
import {
  formatSessionDuration,
  getCurrentStudyCard,
  getNearestUpcomingReviewAt,
  getRemainingSecondsCeil,
  getRemainingTimeMs,
  getSuccessPercentage,
  isTimedWarningActive,
} from '../domain/study';
import type { SessionSummary } from '../domain/types';
import { useStore, type ActionResult } from '../state/StoreContext';
import { useNowOnNextDue } from '../state/useNowOnNextDue';
import './StudyPage.css';

interface CardTimerState {
  cardKey: string;
  remainingMs: number;
}

/** Focused study session view supporting starting, timed mode, mid-session resume, early exit, and summary. */
export function StudyPage() {
  const { deckId } = useParams();
  const {
    store,
    startStudySession,
    answerCurrentCard,
    undoStudyAnswer,
    redoStudyAnswer,
    canUndo,
    canRedo,
    endStudySessionEarly,
  } = useStore();

  const [revealed, setRevealed] = useState(false);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [timedModeSelection, setTimedModeSelection] = useState<boolean>(
    store.settings.timedModeDefault
  );

  const activeSession = store.activeSession;
  const activeIndex = activeSession?.currentIndex ?? -1;
  const deck = store.decks.find((item) => item.id === deckId);
  const deckCards =
    deck !== undefined
      ? store.cards.filter((card) => card.deckId === deck.id)
      : [];
  const now = useNowOnNextDue(deckCards);
  const currentCard =
    deck !== undefined &&
    activeSession !== null &&
    activeSession.deckId === deck.id
      ? getCurrentStudyCard(store)
      : null;

  const activeCardKey =
    activeSession !== null &&
    deck !== undefined &&
    activeSession.deckId === deck.id &&
    currentCard !== null
      ? `${activeSession.id}:${activeSession.currentIndex}:${currentCard.id}`
      : null;

  const [timerState, setTimerState] = useState<CardTimerState>({
    cardKey: '',
    remainingMs: TIMED_CARD_DURATION_MS,
  });

  const lockedCardKeyRef = useRef<string | null>(null);
  const timeoutHandlerRef = useRef<
    (expectedCardId: string, cardKey: string) => void
  >(() => {});

  timeoutHandlerRef.current = (expectedCardId: string, cardKey: string) => {
    if (lockedCardKeyRef.current === cardKey) {
      return;
    }
    lockedCardKeyRef.current = cardKey;
    setErrorMessage(null);
    const result = answerCurrentCard(false, {
      expectedCardId,
      timedOut: true,
    });
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    if (result.summary !== null) {
      setSummary(result.summary);
    }
  };

  useEffect(() => {
    setSummary(null);
    setRevealed(false);
    setErrorMessage(null);
  }, [deckId]);

  useEffect(() => {
    setTimedModeSelection(store.settings.timedModeDefault);
  }, [store.settings.timedModeDefault, deckId]);

  useEffect(() => {
    setRevealed(false);
    lockedCardKeyRef.current = null;
  }, [activeIndex, activeSession?.id]);

  useEffect(() => {
    if (
      activeSession === null ||
      !activeSession.isTimed ||
      deck === undefined ||
      activeSession.deckId !== deck.id ||
      currentCard === null ||
      activeCardKey === null
    ) {
      return;
    }

    const expectedCardId = currentCard.id;
    const cardKey = activeCardKey;
    const deadlineMs = Date.now() + TIMED_CARD_DURATION_MS;
    setTimerState({ cardKey, remainingMs: TIMED_CARD_DURATION_MS });

    let intervalId = 0;

    function syncRemaining() {
      const nextRemaining = getRemainingTimeMs(deadlineMs, Date.now());
      setTimerState({ cardKey, remainingMs: nextRemaining });
      if (nextRemaining === 0) {
        window.clearInterval(intervalId);
        timeoutHandlerRef.current(expectedCardId, cardKey);
      }
    }

    intervalId = window.setInterval(syncRemaining, 100);
    document.addEventListener('visibilitychange', syncRemaining);
    window.addEventListener('focus', syncRemaining);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', syncRemaining);
      window.removeEventListener('focus', syncRemaining);
    };
  }, [
    activeCardKey,
    activeSession?.isTimed,
    activeSession?.deckId,
    deck?.id,
    currentCard?.id,
  ]);

  if (deck === undefined) {
    return (
      <section className="card-panel study-container">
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

  function handleStartSession() {
    if (deck === undefined) return;
    setErrorMessage(null);
    setSummary(null);
    lockedCardKeyRef.current = null;
    const result = startStudySession(deck.id, timedModeSelection);
    if (!result.ok) {
      if (result.reason === 'none-due') {
        setErrorMessage(
          `No due cards right now. Next review: ${new Date(
            result.nearestReviewAt
          ).toLocaleString()}`
        );
      } else if (result.reason === 'active-session-exists') {
        setErrorMessage('Another study session is still in progress.');
      } else {
        setErrorMessage('Could not start study session for this deck.');
      }
    }
  }

  function handleAnswer(knewIt: boolean) {
    if (
      activeSession === null ||
      currentCard === null ||
      activeCardKey === null
    ) {
      return;
    }
    if (lockedCardKeyRef.current === activeCardKey) {
      return;
    }
    lockedCardKeyRef.current = activeCardKey;
    setErrorMessage(null);

    const result = answerCurrentCard(knewIt, {
      expectedCardId: currentCard.id,
    });
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    if (result.summary !== null) {
      setSummary(result.summary);
    }
  }

  function handleEndEarly() {
    setErrorMessage(null);
    const result = endStudySessionEarly();
    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }
    setSummary(result.summary);
  }

  function handleHistoryAction(action: () => ActionResult) {
    setErrorMessage(null);
    lockedCardKeyRef.current = null;
    const result = action();
    if (!result.ok) {
      setErrorMessage(result.error);
    }
  }

  // Summary view after completion or early exit
  if (summary !== null && summary.deckId === deck.id) {
    const successRate = getSuccessPercentage(
      summary.correctCount,
      summary.wrongCount
    );
    const duration = formatSessionDuration(summary.startedAt, summary.endedAt);
    const remainingDue = getDueCardsSorted(deckCards, now);

    return (
      <section className="card-panel study-container">
        <div className="page-header">
          <h1 className="page-title">Session Summary — {deck.name}</h1>
        </div>

        <div className="study-summary-grid">
          <div className="summary-stat">
            <span className="summary-stat-label">Correct</span>
            <strong className="summary-stat-value">{summary.correctCount}</strong>
          </div>
          <div className="summary-stat">
            <span className="summary-stat-label">Wrong</span>
            <strong className="summary-stat-value">{summary.wrongCount}</strong>
          </div>
          <div className="summary-stat">
            <span className="summary-stat-label">Success Rate</span>
            <strong className="summary-stat-value">{successRate}%</strong>
          </div>
          <div className="summary-stat">
            <span className="summary-stat-label">Duration</span>
            <strong className="summary-stat-value">{duration}</strong>
          </div>
          <div className="summary-stat">
            <span className="summary-stat-label">Boxes Changed</span>
            <strong className="summary-stat-value">
              {summary.boxChangedCount}
            </strong>
          </div>
          {summary.isTimed && (
            <div className="summary-stat">
              <span className="summary-stat-label">Timed Out</span>
              <strong className="summary-stat-value">
                {summary.timedOutCount}
              </strong>
            </div>
          )}
        </div>

        <div className="study-state-actions">
          {remainingDue.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleStartSession}
            >
              Study Remaining ({remainingDue.length} due)
            </button>
          )}
          <Link to={`/decks/${deck.id}`} className="btn">
            Back to Deck
          </Link>
          <Link to="/" className="btn">
            Back to Decks
          </Link>
        </div>
      </section>
    );
  }

  // Single-session guard: another deck already has an unfinished session
  if (activeSession !== null && activeSession.deckId !== deck.id) {
    const activeDeck = store.decks.find(
      (item) => item.id === activeSession.deckId
    );
    return (
      <section className="card-panel study-container">
        <div className="page-header">
          <h1 className="page-title">Unfinished Session Active</h1>
        </div>
        <p>
          You already have an unfinished study session for{' '}
          <strong>{activeDeck?.name ?? 'another deck'}</strong> (card{' '}
          {activeSession.currentIndex + 1} of {activeSession.cardIds.length}).
          Only one unfinished session is allowed at a time.
        </p>
        <div className="study-state-actions">
          <Link
            to={`/study/${activeSession.deckId}`}
            className="btn btn-primary"
          >
            Resume {activeDeck?.name ?? 'Active'} Session
          </Link>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              const ended = endStudySessionEarly();
              if (!ended.ok) {
                setErrorMessage(ended.error);
              }
            }}
          >
            End Active Session Early
          </button>
          <Link to="/" className="btn">
            Back to Decks
          </Link>
        </div>
        {errorMessage !== null && (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        )}
      </section>
    );
  }

  // Active session for this deck
  if (activeSession !== null && activeSession.deckId === deck.id) {
    if (currentCard === null) {
      return (
        <section className="card-panel study-container">
          <div className="page-header">
            <h1 className="page-title">Study Session Error</h1>
          </div>
          <p>The current card in this session is no longer available.</p>
          <div className="study-state-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleEndEarly}
            >
              Finish Session
            </button>
            <Link to="/" className="btn">
              Back to Decks
            </Link>
          </div>
        </section>
      );
    }

    const effectiveRemainingMs =
      timerState.cardKey === activeCardKey
        ? timerState.remainingMs
        : TIMED_CARD_DURATION_MS;
    const remainingSeconds = getRemainingSecondsCeil(effectiveRemainingMs);
    const showTimedWarning = isTimedWarningActive(effectiveRemainingMs);

    return (
      <div className="study-container">
        <div className="study-topbar">
          <h1 className="page-title">{deck.name}</h1>
          <div className="study-progress-badges">
            <span className="badge">
              Card {activeSession.currentIndex + 1} of{' '}
              {activeSession.cardIds.length}
            </span>
            <span className="badge badge-box">Box {currentCard.box}</span>
            <span className="badge badge-correct">
              Correct: {activeSession.correctCount}
            </span>
            <span className="badge badge-wrong">
              Wrong: {activeSession.wrongCount}
            </span>
            {activeSession.isTimed && (
              <span
                role="timer"
                aria-live="polite"
                className={
                  showTimedWarning
                    ? 'badge timer-badge timer-badge-warning'
                    : 'badge timer-badge'
                }
              >
                Time left: {remainingSeconds}s
                {showTimedWarning ? ' — Hurry!' : ''}
              </span>
            )}
          </div>
        </div>

        <article className="study-card">
          <div>
            <span className="study-section-label">Question</span>
            <p className="study-card-text">{currentCard.question}</p>
          </div>

          {!revealed ? (
            <div className="study-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setRevealed(true)}
              >
                Show Answer
              </button>
            </div>
          ) : (
            <div className="study-answer-box">
              <span className="study-section-label">Answer</span>
              <p className="study-card-text">{currentCard.answer}</p>
              <div className="study-actions" style={{ marginTop: '1.25rem' }}>
                <button
                  type="button"
                  className="btn btn-knew-it"
                  onClick={() => handleAnswer(true)}
                >
                  I knew it
                </button>
                <button
                  type="button"
                  className="btn btn-did-not-know"
                  onClick={() => handleAnswer(false)}
                >
                  I didn&apos;t know it
                </button>
              </div>
            </div>
          )}
        </article>

        {errorMessage !== null && (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="study-footer">
          {!activeSession.isTimed && (
            <div className="study-history-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={!canUndo}
                onClick={() => handleHistoryAction(undoStudyAnswer)}
              >
                Undo
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!canRedo}
                onClick={() => handleHistoryAction(redoStudyAnswer)}
              >
                Redo
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn-sm study-end-early-btn"
            onClick={handleEndEarly}
          >
            End Session Early
          </button>
        </div>
      </div>
    );
  }

  // Pre-start screen when no unfinished session exists
  const dueCards = getDueCardsSorted(deckCards, now);

  if (deckCards.length === 0) {
    return (
      <section className="card-panel study-container">
        <div className="page-header">
          <h1 className="page-title">Study — {deck.name}</h1>
        </div>
        <div className="empty-state">
          <p>This deck has no flashcards yet. Add some cards before studying.</p>
        </div>
        <div className="study-state-actions">
          <Link to={`/decks/${deck.id}`} className="btn btn-primary">
            Add Flashcards
          </Link>
          <Link to="/" className="btn">
            Back to Decks
          </Link>
        </div>
      </section>
    );
  }

  if (dueCards.length === 0) {
    const nearestReviewAt = getNearestUpcomingReviewAt(deckCards, deck.id, now);
    return (
      <section className="card-panel study-container">
        <div className="page-header">
          <h1 className="page-title">Study — {deck.name}</h1>
        </div>
        <div className="empty-state">
          <p>No cards are due for review right now.</p>
          {nearestReviewAt !== null && (
            <p className="muted-text" style={{ marginBottom: 0 }}>
              Nearest upcoming review:{' '}
              <strong>{new Date(nearestReviewAt).toLocaleString()}</strong>
            </p>
          )}
        </div>
        <div className="study-state-actions">
          <Link to={`/decks/${deck.id}`} className="btn">
            Manage Deck
          </Link>
          <Link to="/" className="btn btn-primary">
            Back to Decks
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="card-panel study-container">
      <div className="page-header">
        <h1 className="page-title">Study — {deck.name}</h1>
      </div>
      <p>
        <strong>{dueCards.length}</strong>{' '}
        {dueCards.length === 1 ? 'card is' : 'cards are'} due for review
        (ordered oldest-due first).
      </p>
      <label className="study-timed-toggle">
        <input
          type="checkbox"
          checked={timedModeSelection}
          onChange={(event) => setTimedModeSelection(event.target.checked)}
        />
        <span>Timed Mode (15 seconds per card)</span>
      </label>
      {errorMessage !== null && (
        <p className="form-error" role="alert">
          {errorMessage}
        </p>
      )}
      <div className="study-state-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleStartSession}
        >
          Start Study Session
        </button>
        <Link to={`/decks/${deck.id}`} className="btn">
          Manage Deck
        </Link>
        <Link to="/" className="btn">
          Back to Decks
        </Link>
      </div>
    </section>
  );
}
