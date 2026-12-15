import { BOX_INTERVAL_UNITS, LEITNER_BOXES } from '../domain/constants';
import { useStore } from '../state/StoreContext';
import './SettingsPage.css';

/** Application settings page persisted automatically to LocalStorage. */
export function SettingsPage() {
  const { store, updateSettings } = useStore();
  const { testModeMinutes, timedModeDefault } = store.settings;
  const unitLabel = testModeMinutes ? 'min' : 'day';

  return (
    <section className="card-panel">
      <div className="page-header">
        <h1 className="page-title">Settings</h1>
      </div>

      <div className="settings-list">
        <label className="setting-row">
          <input
            type="checkbox"
            checked={testModeMinutes}
            onChange={(event) =>
              updateSettings({ testModeMinutes: event.target.checked })
            }
          />
          <span>
            <span className="setting-title">
              Test Mode (Calculate Intervals in Minutes)
            </span>
            <span className="setting-description">
              When enabled, Leitner review intervals use minutes (1, 2, 4, 8, 16
              minutes) instead of days for quick end-to-end testing.
            </span>
          </span>
        </label>

        <label className="setting-row">
          <input
            type="checkbox"
            checked={timedModeDefault}
            onChange={(event) =>
              updateSettings({ timedModeDefault: event.target.checked })
            }
          />
          <span>
            <span className="setting-title">
              Timed Study Mode by Default (15 Seconds per Card)
            </span>
            <span className="setting-description">
              Start study sessions with a 15-second countdown per card and a
              visual warning during the final 5 seconds.
            </span>
          </span>
        </label>
      </div>

      <div className="intervals-preview">
        <h2 className="intervals-preview-title">Active Box Review Intervals</h2>
        <div className="intervals-grid">
          {LEITNER_BOXES.map((box) => {
            const count = BOX_INTERVAL_UNITS[box];
            const suffix = count === 1 ? unitLabel : `${unitLabel}s`;
            return (
              <div key={box} className="interval-chip">
                <span>Box {box}</span>
                <strong>
                  {count} {suffix}
                </strong>
              </div>
            );
          })}
        </div>
      </div>

      <p className="muted-text settings-footer-note">
        Changes are saved automatically in browser LocalStorage.
      </p>
    </section>
  );
}
