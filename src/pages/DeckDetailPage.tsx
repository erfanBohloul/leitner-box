import { Link, useParams } from 'react-router-dom';

/** Single-deck flashcards management page placeholder for Task 1 routing shell. */
export function DeckDetailPage() {
  const { deckId } = useParams();

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">Deck Flashcards</h1>
        <Link to="/">Back to Decks</Link>
      </div>
      <p className="muted-text">
        Flashcards for deck <code>{deckId ?? 'unknown'}</code> will be managed here.
      </p>
    </section>
  );
}
