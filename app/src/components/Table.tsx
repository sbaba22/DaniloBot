import { useState } from 'react';
import {
  ACE_OF_COINS,
  Move,
  MoveStats,
  Observation,
  PlayedCard,
  cardName,
  legalMovesObs,
  nextAlive,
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

interface OrderEntry {
  player: number;
  /** Cosa ha già fatto in questo giro (dichiarazione o "giocata"), se l'ha fatto. */
  done: string | null;
}

/**
 * Ordine del giro in corso: dichiarazioni (dal giocatore dopo il mazziere fino
 * al mazziere) oppure presa (da chi la apre).
 */
function turnOrder(obs: Observation, trick: PlayedCard[], completed: boolean): OrderEntry[] {
  // Presa appena chiusa: l'ordine è quello delle carte (a fine round qualcuno può essere già eliminato).
  if (completed) return trick.map((pc) => ({ player: pc.player, done: 'giocata' }));
  if (!obs.alive.some(Boolean)) return [];
  let first: number;
  if (obs.phase === 'declare') first = nextAlive(obs.alive, obs.dealer);
  else if (trick.length > 0) first = trick[0].player;
  else first = obs.toMove;
  if (!obs.alive[first]) return [];
  const out: OrderEntry[] = [];
  let p = first;
  do {
    let done: string | null = null;
    if (obs.phase === 'declare') {
      const d = obs.declarations[p];
      done = d === null ? null : `dich. ${d}`;
    } else if (trick.some((pc) => pc.player === p)) {
      done = 'giocata';
    }
    out.push({ player: p, done });
    p = nextAlive(obs.alive, p);
  } while (p !== first);
  return out;
}

export function Table({ obs, names, shownTrick, myTurn, onMove, hint, onRequestHint, status }: TableProps) {
  const [aceChoice, setAceChoice] = useState(false);
  const me = obs.me;
  const n = obs.numPlayers;
  const seats = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n);
  const trick = shownTrick ?? obs.trick;
  const trickWinnerPlayer = shownTrick ? trickWinner(shownTrick) : null;
  const legal = myTurn ? legalMovesObs(obs) : [];
  const declSum = obs.declarations.reduce<number>((s, d) => s + (d ?? 0), 0);
  const suggested = hint.stats?.[0]?.move ?? null;
  const myHand = obs.knownHands[me];
  const inRound = obs.phase === 'declare' || obs.phase === 'play';
  const current = inRound && !shownTrick ? obs.toMove : null;
  const order = inRound || shownTrick ? turnOrder(obs, trick, shownTrick !== null) : [];
  const nameOf = (p: number) => (p === me ? 'Tu' : names[p]);

  const playCard = (card: number) => {
    if (!myTurn || obs.phase !== 'play') return;
    if (card === ACE_OF_COINS) setAceChoice(true);
    else onMove({ type: 'play', card, aceHigh: false });
  };

  return (
    <div className="table">
      <div className="opponents">
        {seats.map((p) => (
          <div key={p} className={`seat${current === p ? ' seat-turn' : ''}${!obs.alive[p] ? ' seat-out' : ''}`}>
            <div className="seat-name">
              {names[p]}
              {obs.dealer === p && <span className="badge" title="Mazziere">M</span>}
              {current === p && <span className="turn-tag">di turno</span>}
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

      {order.length > 0 && (
        <ol className="turn-order" aria-label={obs.phase === 'declare' ? 'Ordine delle dichiarazioni' : 'Ordine della presa'}>
          <li className="turn-order-title">{obs.phase === 'declare' ? 'Dichiarazioni' : 'Presa'}</li>
          {order.map((e, i) => [
            i > 0 && (
              <li key={`sep${i}`} className="turn-sep" aria-hidden="true">
                ›
              </li>
            ),
            <li
              key={e.player}
              className={`turn-chip${e.player === current ? ' turn-chip-now' : ''}${e.done ? ' turn-chip-done' : ''}${
                e.player === me ? ' turn-chip-me' : ''
              }`}
              aria-current={e.player === current ? 'step' : undefined}
            >
              <span className="turn-chip-pos">{i + 1}</span>
              <span className="turn-chip-name">{nameOf(e.player)}</span>
              {e.done && obs.phase === 'declare' && <span className="turn-chip-done-label">{e.done}</span>}
            </li>,
          ])}
        </ol>
      )}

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
              <span className="trick-player">{nameOf(pc.player)}</span>
            </div>
          ))}
        </div>
        {trick.length > 0 && status && <div className="trick-status">{status}</div>}
      </div>

      <div className={`me${current === me ? ' seat-turn' : ''}`}>
        <div className="me-info">
          <span className="seat-name">
            {names[me]}
            {obs.dealer === me && <span className="badge">M</span>}
            {current === me && <span className="turn-tag">di turno</span>}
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

        {myTurn && obs.phase === 'play' && (
          <div className="turn-msg">
            Tocca a te{obs.trick.length === 0 ? ' aprire la presa' : ''}: scegli una carta
          </div>
        )}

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
