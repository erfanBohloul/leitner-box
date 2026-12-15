import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useStore } from '../state/StoreContext';
import './Layout.css';

interface LayoutProps {
  children: ReactNode;
}

/** Shared navigation shell and responsive container for all application views. */
export function Layout({ children }: LayoutProps) {
  const { warnings, dismissWarnings } = useStore();

  return (
    <div className="app-shell">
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
      <main className="app-main">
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
        {children}
      </main>
    </div>
  );
}
