import { Link, useParams } from 'react-router-dom';

/** Focused study session page placeholder for Task 1 routing shell. */
export function StudyPage() {
  const { deckId } = useParams();

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">Study Session</h1>
        <Link to="/">Back to Decks</Link>
      </div>
      <p className="muted-text">
        Study session for deck <code>{deckId ?? 'unknown'}</code> will run here.
      </p>
    </section>
  );
}
