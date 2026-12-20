import { useState } from 'react';
import {
  ACE_OF_COINS,
  Move,
  MoveStats,
  Observation,
  PlayedCard,
  cardName,
  legalMovesObs,
  trickWinner,
} from '@danilobot/engine';
import { Card } from './Card';

export function moveLabel(m: Move): string {
  if (m.type === 'declare') return `Dichiara ${m.n}`;
  if (m.card === ACE_OF_COINS) return `Asso di Denari ${m.aceHigh ? 'alto' : 'basso'}`;
  return cardName(m.card);
}

export interface HintState {
  allowed: boolean;
  loading: boolean;
  stats: MoveStats[] | null;
}

interface TableProps {
  obs: Observation;
  names: string[];
  /** Presa appena completata da mostrare per qualche istante. */
  shownTrick: PlayedCard[] | null;
  myTurn: boolean;
  onMove: (m: Move) => void;
  hint: HintState;
  onRequestHint: () => void;
  status?: string;
}

function Lives({ n }: { n: number }) {
  return (
    <span className="lives" aria-label={`${n} vite`}>
      {Array.from({ length: Math.max(0, n) }, (_, i) => (
        <span key={i}>♥</span>
      ))}
      {n <= 0 && <span className="out">eliminato</span>}
    </span>
  );
}

export function Table({ obs, names, shownTrick, myTurn, onMove, hint, onRequestHint, status }: TableProps) {
  const [aceChoice, setAceChoice] = useState(false);
  const me = obs.me;
  const n = obs.numPlayers;
  const order = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n);
  const trick = shownTrick ?? obs.trick;
  const trickWinnerPlayer = shownTrick ? trickWinner(shownTrick) : null;
  const legal = myTurn ? legalMovesObs(obs) : [];
  const declSum = obs.declarations.reduce<number>((s, d) => s + (d ?? 0), 0);
  const suggested = hint.stats?.[0]?.move ?? null;
  const myHand = obs.knownHands[me];

  const playCard = (card: number) => {
    if (!myTurn || obs.phase !== 'play') return;
    if (card === ACE_OF_COINS) setAceChoice(true);
    else onMove({ type: 'play', card, aceHigh: false });
  };

  return (
    <div className="table">
      <div className="opponents">
        {order.map((p) => (
          <div
            key={p}
            className={`seat${obs.toMove === p && (obs.phase === 'declare' || obs.phase === 'play') ? ' seat-turn' : ''}${
              !obs.alive[p] ? ' seat-out' : ''
            }`}
          >
            <div className="seat-name">
              {names[p]}
              {obs.dealer === p && <span className="badge" title="Mazziere">M</span>}
            </div>
            <Lives n={obs.lives[p]} />
            {obs.alive[p] && (
              <>
                <div className="seat-stats">
                  <span>Dich. {obs.declarations[p] ?? '–'}</span>
                  <span>Prese {obs.tricksWon[p]}</span>
                </div>
                <div className="seat-cards">
                  {obs.knownHands[p]
                    ? obs.knownHands[p]!.map((c) => <Card key={c} card={c} size="sm" />)
                    : Array.from({ length: obs.handSizes[p] }, (_, i) => <Card key={i} card={null} size="sm" />)}
                </div>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="trick-area">
        <div className="trick-info">
          {obs.cardsPerPlayer} {obs.cardsPerPlayer === 1 ? 'carta' : 'carte'} · dichiarate {declSum}/
          {obs.cardsPerPlayer}
        </div>
        <div className="trick-cards">
          {trick.length === 0 && <span className="trick-empty">{status ?? ''}</span>}
          {trick.map((pc) => (
            <div key={pc.card} className={`trick-slot${trickWinnerPlayer === pc.player ? ' trick-winner' : ''}`}>
              <Card card={pc.card} aceHigh={pc.card === ACE_OF_COINS ? pc.aceHigh : undefined} />
              <span className="trick-player">{pc.player === me ? 'Tu' : names[pc.player]}</span>
            </div>
          ))}
        </div>
        {trick.length > 0 && status && <div className="trick-status">{status}</div>}
      </div>

      <div className={`me${myTurn ? ' seat-turn' : ''}`}>
        <div className="me-info">
          <span className="seat-name">
            {names[me]}
            {obs.dealer === me && <span className="badge">M</span>}
          </span>
          <Lives n={obs.lives[me]} />
          <span>Dich. {obs.declarations[me] ?? '–'}</span>
          <span>Prese {obs.tricksWon[me]}</span>
        </div>

        <div className="hand">
          {myHand
            ? myHand
                .slice()
                .sort((a, b) => a - b)
                .map((c) => (
                  <Card
                    key={c}
                    card={c}
                    size="lg"
                    onClick={() => playCard(c)}
                    disabled={!myTurn || obs.phase !== 'play'}
                    highlight={suggested?.type === 'play' && suggested.card === c}
                    label={cardName(c)}
                  />
                ))
            : obs.alive[me] && (
                <div className="hidden-card">
                  <Card card={null} size="lg" />
                  <span>La tua carta è nascosta: vedi solo quelle degli altri</span>
                </div>
              )}
        </div>

        {myTurn && obs.phase === 'declare' && (
          <div className="declare-bar">
            <span>Quante prese farai?</span>
            <div className="declare-buttons">
              {Array.from({ length: obs.cardsPerPlayer + 1 }, (_, d) => {
                const ok = legal.some((m) => m.type === 'declare' && m.n === d);
                const isHint = suggested?.type === 'declare' && suggested.n === d;
                return (
                  <button
                    key={d}
                    type="button"
                    className={`declare-btn${isHint ? ' hinted' : ''}`}
                    disabled={!ok}
                    title={ok ? undefined : 'Vietato: il totale non può essere uguale alle carte'}
                    onClick={() => onMove({ type: 'declare', n: d })}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {myTurn && obs.phase === 'play' && <div className="turn-msg">Tocca a te: scegli una carta</div>}

        {hint.allowed && myTurn && (
          <div className="hint">
            {!hint.stats && (
              <button type="button" className="hint-btn" onClick={onRequestHint} disabled={hint.loading}>
                {hint.loading ? 'Sto pensando…' : '💡 Suggerimento'}
              </button>
            )}
            {hint.stats && (
              <ul className="hint-list">
                {hint.stats.slice(0, 3).map((s, i) => (
                  <li key={i} className={i === 0 ? 'best' : ''}>
                    <span>{moveLabel(s.move)}</span>
                    <span className="hint-value">−{s.expectedLivesLost.toFixed(2)} vite attese</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {aceChoice && (
        <div className="modal-backdrop" onClick={() => setAceChoice(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Asso di Denari</h3>
            <p>Alto vince sempre la presa, basso la perde sempre.</p>
            <div className="modal-actions">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setAceChoice(false);
                  onMove({ type: 'play', card: ACE_OF_COINS, aceHigh: true });
                }}
              >
                Alto
              </button>
              <button
                type="button"
                onClick={() => {
                  setAceChoice(false);
                  onMove({ type: 'play', card: ACE_OF_COINS, aceHigh: false });
                }}
              >
                Basso
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
