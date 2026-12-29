import { makeCard } from '@danilobot/engine';
import { useState } from 'react';
import { Card } from '../components/Card';
import { Notifications } from '../components/Notifications';
import { DECKS, setDeck, useDeck } from '../game/deck';
import { setVibration, vibrationOn, vibrationSupported } from '../game/vibration';

/** Carte d'esempio: Asso di Denari, Sette di Coppe, Cavallo di Spade, Re di Bastoni. */
const PREVIEW = [makeCard(3, 0), makeCard(2, 6), makeCard(1, 8), makeCard(0, 9)];

export function Settings({ onBack, onAccount }: { onBack: () => void; onAccount: () => void }) {
  const deck = useDeck();
  const [vibration, setVibrationState] = useState(vibrationOn);
  const canVibrate = vibrationSupported();
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Impostazioni</h2>
      </header>
      <Notifications onAccount={onAccount} />
      <section className="panel">
        <h3>📳 Vibrazione</h3>
        <label className="field toggle">
          <input
            type="checkbox"
            checked={canVibrate && vibration}
            disabled={!canVibrate}
            onChange={(e) => {
              setVibration(e.target.checked);
              setVibrationState(e.target.checked);
            }}
          />
          <span>Vibra quando tocca a te</span>
        </label>
        {!canVibrate && (
          <small className="muted">Questo dispositivo non lo permette (gli iPhone non fanno vibrare le app web).</small>
        )}
      </section>
      <h3>Mazzo di carte</h3>
      <div className="deck-options" role="radiogroup" aria-label="Mazzo di carte">
        {DECKS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={deck === d.id}
            className={`deck-option${deck === d.id ? ' active' : ''}`}
            onClick={() => setDeck(d.id)}
          >
            <span className="deck-option-title">
              {d.label}
              {deck === d.id && <span>✓</span>}
            </span>
            <small className="muted">{d.description}</small>
            <span className="deck-preview">
              {PREVIEW.map((c) => (
                <Card key={c} card={c} size="lg" deck={d.id} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <small className="muted">
        Le immagini delle carte regionali vengono da Wikimedia Commons (pubblico dominio).
      </small>
    </div>
  );
}
