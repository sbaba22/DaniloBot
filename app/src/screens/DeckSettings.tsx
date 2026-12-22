import { makeCard } from '@danilobot/engine';
import { Card } from '../components/Card';
import { DECKS, setDeck, useDeck } from '../game/deck';

/** Carte d'esempio: Asso di Denari, Sette di Coppe, Cavallo di Spade, Re di Bastoni. */
const PREVIEW = [makeCard(3, 0), makeCard(2, 6), makeCard(1, 8), makeCard(0, 9)];

export function DeckSettings({ onBack }: { onBack: () => void }) {
  const deck = useDeck();
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Mazzo di carte</h2>
      </header>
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
