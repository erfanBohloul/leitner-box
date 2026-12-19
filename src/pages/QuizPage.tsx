import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  advanceWrittenQuiz,
  getQuizSummary,
  startWrittenQuiz,
  submitWrittenQuizAnswer,
  type WrittenQuizState,
} from '../domain/quiz';
import { getSuccessPercentage } from '../domain/study';
import type { Deck, Flashcard } from '../domain/types';
import { useStore } from '../state/StoreContext';
import './QuizPage.css';

function buildInitialQuiz(
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  deckId: string | undefined
): WrittenQuizState | null {
  if (deckId === undefined) {
    return null;
  }
  const started = startWrittenQuiz(decks, cards, deckId);
  return started.ok ? started.quiz : null;
}

/** Independent written-answer quiz per deck; never mutates Leitner boxes or review times. */
export function QuizPage() {
  const { deckId } = useParams();
  const { store } = useStore();

  const [quiz, setQuiz] = useState<WrittenQuizState | null>(() =>
    buildInitialQuiz(store.decks, store.cards, deckId)
  );
  const [answerInput, setAnswerInput] = useState('');
  const initializedDeckIdRef = useRef(deckId);

  useEffect(() => {
    if (initializedDeckIdRef.current === deckId) {
      return;
    }
    initializedDeckIdRef.current = deckId;
    setQuiz(buildInitialQuiz(store.decks, store.cards, deckId));
    setAnswerInput('');
  }, [deckId, store.decks, store.cards]);

  const deck = store.decks.find((item) => item.id === deckId);

  if (deck === undefined) {
    return (
      <section className="card-panel quiz-container">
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

  const deckCards = store.cards.filter((card) => card.deckId === deck.id);

  if (deckCards.length === 0 || quiz === null) {
    return (
      <section className="card-panel quiz-container">
        <div className="page-header">
          <h1 className="page-title">Written Quiz — {deck.name}</h1>
        </div>
        <div className="empty-state">
          <p>This deck has no flashcards yet. Add some cards before starting a quiz.</p>
        </div>
        <div className="quiz-actions" style={{ marginTop: '1rem' }}>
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

  function handleSubmitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (quiz === null) {
      return;
    }
    const result = submitWrittenQuizAnswer(quiz, answerInput);
    if (result.ok) {
      setQuiz(result.quiz);
    }
  }

  function handleNextQuestion() {
    if (quiz === null) {
      return;
    }
    const result = advanceWrittenQuiz(quiz);
    if (result.ok) {
      setQuiz(result.quiz);
      setAnswerInput('');
    }
  }

  function handleRetakeQuiz() {
    if (deck === undefined) {
      return;
    }
    setQuiz(buildInitialQuiz(store.decks, store.cards, deck.id));
    setAnswerInput('');
  }

  if (quiz.phase === 'completed') {
    const summary = getQuizSummary(quiz);
    const scorePercent = getSuccessPercentage(
      summary.correctCount,
      summary.wrongCount
    );

    return (
      <section className="card-panel quiz-container">
        <div className="page-header">
          <h1 className="page-title">Written Quiz Results — {deck.name}</h1>
        </div>
        <p className="muted-text">
          Practice session only — card Leitner boxes and review timestamps were
          not changed.
        </p>

        <div className="quiz-summary-grid">
          <div className="quiz-stat">
            <span className="quiz-stat-label">Questions</span>
            <strong className="quiz-stat-value">{summary.totalAnswered}</strong>
          </div>
          <div className="quiz-stat">
            <span className="quiz-stat-label">Correct</span>
            <strong className="quiz-stat-value">{summary.correctCount}</strong>
          </div>
          <div className="quiz-stat">
            <span className="quiz-stat-label">Wrong</span>
            <strong className="quiz-stat-value">{summary.wrongCount}</strong>
          </div>
          <div className="quiz-stat">
            <span className="quiz-stat-label">Score</span>
            <strong className="quiz-stat-value">{scorePercent}%</strong>
          </div>
        </div>

        <div className="quiz-mistakes-section">
          <h2 className="quiz-section-heading">
            Mistakes ({summary.mistakes.length})
          </h2>
          {summary.mistakes.length === 0 ? (
            <div className="empty-state">
              <p>Perfect score! You answered every question correctly.</p>
            </div>
          ) : (
            <div className="card-list">
              {summary.mistakes.map((mistake, index) => (
                <article
                  key={`${mistake.cardId}-${index}`}
                  className="card-item"
                >
                  <div>
                    <span className="card-side-label">Question</span>
                    <p className="card-side-text">{mistake.question}</p>
                  </div>
                  <div className="card-qa-grid">
                    <div>
                      <span className="card-side-label">Your Answer</span>
                      <p className="card-side-text">
                        {mistake.userAnswer.length > 0
                          ? mistake.userAnswer
                          : '(blank)'}
                      </p>
                    </div>
                    <div>
                      <span className="card-side-label">Correct Answer</span>
                      <p className="card-side-text">{mistake.correctAnswer}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="quiz-actions" style={{ marginTop: '1.25rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleRetakeQuiz}
          >
            Retake Quiz
          </button>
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

  const currentCard = quiz.cards[quiz.currentIndex];
  const runningSummary = getQuizSummary(quiz);

  if (currentCard === undefined) {
    return null;
  }

  return (
    <div className="quiz-container">
      <div className="quiz-topbar">
        <h1 className="page-title">Written Quiz — {deck.name}</h1>
        <div className="quiz-badges">
          <span className="badge">
            Question {quiz.currentIndex + 1} of {quiz.cards.length}
          </span>
          <span className="badge quiz-badge-correct">
            Correct: {runningSummary.correctCount}
          </span>
          <span className="badge quiz-badge-wrong">
            Wrong: {runningSummary.wrongCount}
          </span>
        </div>
      </div>

      <article className="quiz-card">
        <div>
          <span className="card-side-label">Question</span>
          <p className="quiz-question-text">{currentCard.question}</p>
        </div>

        {quiz.phase === 'answering' ? (
          <form className="quiz-form" onSubmit={handleSubmitAnswer} noValidate>
            <label htmlFor="quiz-answer-input" className="field-label">
              Your Answer
            </label>
            <input
              id="quiz-answer-input"
              type="text"
              className="input"
              placeholder="Type your answer..."
              value={answerInput}
              onChange={(event) => setAnswerInput(event.target.value)}
              autoFocus
            />
            <div className="quiz-actions">
              <button type="submit" className="btn btn-primary">
                Submit Answer
              </button>
            </div>
          </form>
        ) : (
          quiz.lastAttempt !== null && (
            <div
              className={
                quiz.lastAttempt.isCorrect
                  ? 'quiz-feedback quiz-feedback-correct'
                  : 'quiz-feedback quiz-feedback-wrong'
              }
              role="status"
            >
              <p className="quiz-feedback-status">
                {quiz.lastAttempt.isCorrect ? 'Correct!' : 'Incorrect'}
              </p>
              <div className="card-qa-grid">
                <div>
                  <span className="card-side-label">Your Answer</span>
                  <p className="card-side-text">
                    {quiz.lastAttempt.userAnswer.length > 0
                      ? quiz.lastAttempt.userAnswer
                      : '(blank)'}
                  </p>
                </div>
                <div>
                  <span className="card-side-label">Correct Answer</span>
                  <p className="card-side-text">
                    {quiz.lastAttempt.correctAnswer}
                  </p>
                </div>
              </div>
              <div className="quiz-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleNextQuestion}
                  autoFocus
                >
                  {quiz.currentIndex + 1 < quiz.cards.length
                    ? 'Next Question'
                    : 'View Results'}
                </button>
              </div>
            </div>
          )
        )}
      </article>

      <div className="quiz-footer">
        <Link to={`/decks/${deck.id}`} className="btn btn-sm">
          Exit Quiz
        </Link>
      </div>
    </div>
  );
}
