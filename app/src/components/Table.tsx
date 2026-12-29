import { CSSProperties, useState } from 'react';
import {
  ACE_OF_COINS,
  BACKS,
  Move,
  MoveStats,
  Observation,
  PlayedCard,
  cardName,
  legalMovesObs,
  nextAlive,
  trickWinner,
} from '@danilobot/engine';
import { useTurnVibration } from '../game/vibration';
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
  /** Fumetti della chat, per posto. */
  bubbles?: Record<number, string>;
  /** Dorso scelto da ogni giocatore; i bot (null) hanno quello classico. */
  backs?: (string | null)[];
  /** Da eliminato: a chi ho chiesto di vedere le carte e chi ha accettato. */
  spectate?: { asked: number[]; shown: number[]; onAsk: (player: number) => void };
  /** Eliminati che vedono le mie carte. */
  viewers?: { name: string; onStop: () => void }[];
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

/**
 * Ordine del giro in corso: dichiarazioni (dal giocatore dopo il mazziere fino
 * al mazziere) oppure presa (da chi la apre).
 */
function turnOrder(obs: Observation, trick: PlayedCard[], completed: boolean): number[] {
  // Presa appena chiusa: l'ordine è quello delle carte (a fine round qualcuno può essere già eliminato).
  if (completed) return trick.map((pc) => pc.player);
  if (!obs.alive.some(Boolean)) return [];
  let first: number;
  if (obs.phase === 'declare') first = nextAlive(obs.alive, obs.dealer);
  else if (trick.length > 0) first = trick[0].player;
  else first = obs.toMove;
  if (!obs.alive[first]) return [];
  const out: number[] = [];
  let p = first;
  do {
    out.push(p);
    p = nextAlive(obs.alive, p);
  } while (p !== first);
  return out;
}

type Point = [x: number, y: number];

/**
 * Disposizione attorno al tavolo, in senso orario partendo da me (in basso).
 * Tutte le coordinate sono percentuali. seats: gli avversari; cards: le carte
 * giocate, la mia per prima; arrows: le frecce tra un posto e il successivo,
 * con la rotazione in gradi (0 = verso destra).
 * Le misure dei posti sono in styles.css: cambiandole va ricontrollato che
 * niente si sovrapponga.
 */
const LAYOUTS: Record<number, { seats: Point[]; cards: Point[]; arrows: [x: number, y: number, deg: number][] }> = {
  3: {
    seats: [[0, 20], [100, 20]],
    cards: [[50, 100], [0, 25], [100, 25]],
    arrows: [[15, 75, -120], [50, 10, 0], [85, 75, 120]],
  },
  4: {
    seats: [[0, 55], [50, 0], [100, 55]],
    cards: [[50, 100], [0, 50], [50, 0], [100, 50]],
    arrows: [[15, 86, -120], [20, 17, -45], [80, 17, 45], [85, 86, 120]],
  },
  5: {
    seats: [[0, 75], [15, 0], [85, 0], [100, 75]],
    cards: [[50, 100], [0, 50], [0, 0], [100, 0], [100, 50]],
    arrows: [[15, 92, -120], [15, 42, -90], [50, 16, 0], [85, 42, 90], [85, 92, 120]],
  },
  6: {
    seats: [[0, 90], [0, 28], [50, 0], [100, 28], [100, 90]],
    cards: [[50, 100], [0, 66], [0, 26], [50, 0], [100, 26], [100, 66]],
    arrows: [[15, 97, -150], [15, 56, -90], [22, 10, -45], [78, 10, 45], [85, 56, 90], [85, 97, 150]],
  },
};

/** Posiziona un elemento in percentuale senza farlo mai uscire dal contenitore. */
const at = ([x, y]: Point): CSSProperties => ({ left: `${x}%`, top: `${y}%`, transform: `translate(-${x}%, -${y}%)` });

/** Verso dove volano le carte prese: il centro del posto di chi vince, o in basso verso di me (null). */
function flyTo(seat: Point | null): CSSProperties {
  if (!seat) return { '--to-x': '50%', '--to-y': 'calc(100% + 80px)' } as CSSProperties;
  // Dalle percentuali del tavolo (posti) a quelle dell'area delle carte, più stretta: vedi .trick-cards.
  const [x, y] = [seat[0] / 100, seat[1] / 100];
  return {
    '--to-x': `calc(${seat[0]}% + var(--seat-w) * ${x - 0.5})`,
    '--to-y': `calc(${seat[1]}% + (var(--trick-top) + var(--trick-bottom) - var(--seat-h)) * ${y} + var(--seat-h) / 2 - var(--trick-top))`,
  } as CSSProperties;
}

function Stats({ declared, won }: { declared: number | null; won: number }) {
  return (
    <div className="stats">
      <div className="stat stat-declared">
        <span className="stat-label">Dich.</span>
        <strong>{declared ?? '–'}</strong>
      </div>
      <div className="stat">
        <span className="stat-label">Prese</span>
        <strong>{won}</strong>
      </div>
    </div>
  );
}

/** Al posto della mia mano, quando sono eliminato: le carte di chi accetta di mostrarle. */
function Spectator({
  obs,
  names,
  asked,
  shown,
  onAsk,
}: { obs: Observation; names: string[] } & NonNullable<TableProps['spectate']>) {
  const [chosen, setChosen] = useState<number | null>(null);
  const visible = shown.filter((p) => obs.alive[p]);
  const watching = chosen !== null && visible.includes(chosen) ? chosen : (visible.at(-1) ?? null);
  const players = names.flatMap((_, i) => {
    const p = (obs.me + i) % names.length;
    return obs.alive[p] ? [p] : [];
  });
  return (
    <div className="spectator">
      <span className="muted">
        {watching === null ? 'Sei fuori. Chiedi a qualcuno di mostrarti le carte:' : `Carte di ${names[watching]}`}
      </span>
      <div className="chips">
        {players.map((p) => (
          <button
            key={p}
            type="button"
            className={p === watching ? 'active' : ''}
            disabled={asked.includes(p)}
            onClick={() => {
              setChosen(p);
              if (!visible.includes(p)) onAsk(p);
            }}
          >
            {visible.includes(p) ? '👁 ' : ''}
            {names[p]}
            {asked.includes(p) ? ' (in attesa…)' : ''}
          </button>
        ))}
      </div>
      {watching !== null && (
        <div className="hand fan">
          {(obs.knownHands[watching] ?? [])
            .slice()
            .sort((a, b) => a - b)
            .map((c) => (
              <div key={c} className="fan-slot">
                <Card card={c} size="lg" label={cardName(c)} />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

export function Table({
  obs,
  names,
  shownTrick,
  myTurn,
  onMove,
  hint,
  onRequestHint,
  status,
  bubbles = {},
  backs,
  spectate,
  viewers = [],
}: TableProps) {
  useTurnVibration(myTurn);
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
  const layout = LAYOUTS[n];
  const oneCard = obs.cardsPerPlayer === 1;
  const bubble = (p: number) =>
    bubbles[p] && (
      <div className="bubble" role="status">
        <span>{bubbles[p]}</span>
      </div>
    );

  /** Numero nel giro, nome e mazziere: uguale per me e per gli avversari. */
  const nameRow = (p: number) => {
    const pos = order.indexOf(p) + 1;
    return (
      <div className="seat-name">
        {pos > 0 && (
          <span className="seat-pos" title={obs.phase === 'declare' ? 'Ordine di dichiarazione' : 'Ordine nella presa'}>
            {pos}
          </span>
        )}
        <span className="seat-name-text">{names[p]}</span>
        {obs.dealer === p && (
          <span className="badge" title="Mazziere">
            M
          </span>
        )}
      </div>
    );
  };

  const playCard = (card: number) => {
    if (!myTurn || obs.phase !== 'play') return;
    if (card === ACE_OF_COINS) setAceChoice(true);
    else onMove({ type: 'play', card, aceHigh: false });
  };

  return (
    <div className="table">
      <div className="table-info">
        <span>
          Round da <strong>{obs.cardsPerPlayer}</strong> {oneCard ? 'carta' : 'carte'}
        </span>
        <span>
          Prese dichiarate: <strong>{declSum}</strong>
        </span>
      </div>

      <div className={`board board-${n}`}>
        <div className="board-top" />
        {layout.arrows.map(([x, y, deg], i) => (
          <span
            key={i}
            className="board-arrow"
            style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) rotate(${deg}deg)` }}
            aria-hidden="true"
          >
            <svg width="18" height="18" viewBox="0 0 18 18">
              <path d="M5 2l8 7-8 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        ))}

        {seats.map((p, i) => {
          // Le mani intere mostrate a un eliminato si guardano in basso, in grande.
          const known = oneCard ? obs.knownHands[p] : null;
          const x = layout.seats[i][0];
          return (
            <div
              key={p}
              className={`seat${oneCard ? ' seat-one' : ''}${current === p ? ' seat-turn' : ''}${
                !obs.alive[p] ? ' seat-out' : ''
              }${bubbles[p] ? ' seat-talking' : ''}${x < 50 ? ' seat-left' : x > 50 ? ' seat-right' : ''}${trickWinnerPlayer === p ? ' seat-winner' : ''}`}
              style={at(layout.seats[i])}
              aria-current={current === p ? 'step' : undefined}
            >
              {nameRow(p)}
              <Lives n={obs.lives[p]} />
              {obs.alive[p] && (
                <div className="seat-body">
                  <Stats declared={obs.declarations[p]} won={obs.tricksWon[p]} />
                  <div className="fan">
                    {Array.from({ length: obs.handSizes[p] }, (_, k) => (
                      <div key={k} className="fan-slot">
                        <Card card={known?.[k] ?? null} size={known ? 'md' : 'sm'} back={backs?.[p] ?? BACKS[0].id} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {current === p && <span className="turn-tag">di turno</span>}
              {bubble(p)}
            </div>
          );
        })}

        <div
          className={`trick-cards${trickWinnerPlayer !== null ? ' trick-collect' : ''}`}
          style={trickWinnerPlayer !== null ? flyTo(layout.seats[seats.indexOf(trickWinnerPlayer)] ?? null) : undefined}
        >
          {trick.length === 0 && inRound && order.length > 0 && (
            <div className="trick-empty">
              <strong>
                {obs.phase === 'declare'
                  ? 'Dichiarazioni'
                  : `Presa ${obs.completedTricks.length + 1} di ${obs.cardsPerPlayer}`}
              </strong>
              <span>{order[0] === me ? 'Inizi tu' : `Inizia ${names[order[0]]}`}</span>
            </div>
          )}
          {trick.map((pc) => {
            const [x, y] = layout.cards[(pc.player - me + n) % n];
            return (
              <div
                key={pc.card}
                className={`trick-slot${trickWinnerPlayer === pc.player ? ' trick-winner' : ''}`}
                // Le carte più in basso stanno sopra: l'angolo con il valore resta sempre visibile.
                style={{ ...at([x, y]), zIndex: y + 1 }}
              >
                {/* La carta arriva dalla parte di chi l'ha giocata. */}
                <div
                  className="trick-card"
                  style={{ '--from-x': `${(x - 50) * 0.8}px`, '--from-y': `${(y - 50) * 0.8}px` } as CSSProperties}
                >
                  <Card
                    card={pc.card}
                    aceHigh={pc.card === ACE_OF_COINS ? pc.aceHigh : undefined}
                    label={`${cardName(pc.card)}, ${pc.player === me ? 'tua' : `di ${names[pc.player]}`}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div
        className={`me${current === me ? ' seat-turn' : ''}${trickWinnerPlayer === me ? ' seat-winner' : ''}`}
        aria-current={current === me ? 'step' : undefined}
      >
        {bubble(me)}
        <div className="me-info">
          <div className="me-name">
            {nameRow(me)}
            <Lives n={obs.lives[me]} />
            {viewers.map((v, i) => (
              <button
                key={i}
                type="button"
                className="link viewer"
                onClick={() => confirm(`Smettere di mostrare le carte a ${v.name}?`) && v.onStop()}
              >
                👁 {v.name} vede le tue carte
              </button>
            ))}
          </div>
          {obs.alive[me] && <Stats declared={obs.declarations[me]} won={obs.tricksWon[me]} />}
        </div>

        {!obs.alive[me] && inRound && spectate && <Spectator obs={obs} names={names} {...spectate} />}

        <div className="hand fan" hidden={!obs.alive[me]}>
          {myHand
            ? myHand
                .slice()
                .sort((a, b) => a - b)
                .map((c) => (
                  <div key={c} className="fan-slot">
                    <Card
                      card={c}
                      size="lg"
                      onClick={() => playCard(c)}
                      disabled={!myTurn || obs.phase !== 'play'}
                      highlight={suggested?.type === 'play' && suggested.card === c}
                      label={cardName(c)}
                    />
                  </div>
                ))
            : obs.alive[me] && (
                <div className="hidden-card">
                  <Card card={null} size="lg" />
                  <span>La tua carta è nascosta: vedi solo quelle degli altri</span>
                </div>
              )}
        </div>

        {/* Altezza fissa: il tavolo non deve spostarsi quando cambia il turno. */}
        <div className="me-action">
          {!myTurn && status && <div className="status">{status}</div>}
          {myTurn && (
            <div className="me-prompt">
              {obs.phase === 'declare' ? (
                <span>Quante prese farai?</span>
              ) : (
                <span className="turn-msg">
                  Tocca a te{obs.trick.length === 0 ? ' aprire la presa' : ''}: scegli una carta
                </span>
              )}
              {hint.allowed && !hint.stats && (
                <button type="button" className="hint-btn" onClick={onRequestHint} disabled={hint.loading}>
                  {hint.loading ? '💡 …' : '💡 Aiuto'}
                </button>
              )}
            </div>
          )}
          {myTurn && obs.phase === 'declare' && (
            <div className="declare-bar">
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
          )}
        </div>

        {hint.allowed && myTurn && hint.stats && (
          <ul className="hint-list">
            {hint.stats.slice(0, 3).map((h, i) => (
              <li key={i} className={i === 0 ? 'best' : ''}>
                <span>{moveLabel(h.move)}</span>
                <span className="hint-value">−{h.expectedLivesLost.toFixed(2)} vite attese</span>
              </li>
            ))}
          </ul>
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
