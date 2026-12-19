import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useStore } from '../state/StoreContext';
import './Layout.css';

interface LayoutProps {
  children: ReactNode;
}

/** Shared navigation shell and responsive container for all application views. */
export function Layout({ children }: LayoutProps) {
  const { store, warnings, dismissWarnings } = useStore();
  const location = useLocation();
  const activeSession = store.activeSession;
  const activeDeck =
    activeSession !== null
      ? store.decks.find((deck) => deck.id === activeSession.deckId)
      : undefined;
  const showResumeBanner =
    activeSession !== null &&
    location.pathname !== `/study/${activeSession.deckId}`;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <NavLink to="/" className="brand-link">
            Leitner Box
          </NavLink>
          <nav className="app-nav" aria-label="Primary navigation">
            <NavLink
              to="/"
              end
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
            >
              Decks
            </NavLink>
            <NavLink
              to="/cards"
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
            >
              All Cards
            </NavLink>
            <NavLink
              to="/settings"
              className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
            >
              Settings
            </NavLink>
          </nav>
        </div>
      </header>
      <main id="main-content" className="app-main" tabIndex={-1}>
        {warnings.length > 0 && (
          <div className="storage-alert" role="alert">
            <div className="storage-alert-content">
              <strong>Storage notice:</strong>
              <ul>
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              className="storage-alert-dismiss"
              onClick={dismissWarnings}
            >
              Dismiss
            </button>
          </div>
        )}
        {showResumeBanner && activeSession !== null && (
          <div className="resume-banner">
            <span>
              Unfinished study session:{' '}
              <strong>{activeDeck?.name ?? 'Deck'}</strong> (Card{' '}
              {activeSession.currentIndex + 1} of {activeSession.cardIds.length})
            </span>
            <Link
              to={`/study/${activeSession.deckId}`}
              className="btn btn-primary btn-sm"
            >
              Resume Session
            </Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
