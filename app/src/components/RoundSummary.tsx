import { type EloChange, type Observation, skillStats } from '@danilobot/engine';
import { type ReactNode, useEffect, useState } from 'react';
import { loadAccount } from '../game/account';
import { loadRecords } from '../game/records';
import { type Unlock, newUnlocks, saveUnlocks } from '../game/unlocks';

/** Riepilogo di fine round / fine partita. */
export function RoundSummary({
  obs,
  names,
  elo,
  note,
  children,
}: {
  obs: Observation;
  names: string[];
  elo?: EloChange[] | null;
  /** Righe in più sotto la tabella. */
  note?: ReactNode;
  children: ReactNode;
}) {
  const over = obs.phase === 'gameOver';
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h3>{over ? 'Partita finita' : `Fine round ${obs.roundIndex + 1}`}</h3>
        {over && obs.winner !== null && (
          <p className="winner">{obs.winner === obs.me ? '🏆 Hai vinto!' : `🏆 Vince ${names[obs.winner]}`}</p>
        )}
        <table className="summary">
          <thead>
            <tr>
              <th></th>
              <th>Dich.</th>
              <th>Prese</th>
              <th>Vite perse</th>
              <th>Vite</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name, p) =>
              obs.declarations[p] === null ? null : (
                <tr key={p} className={obs.roundLivesLost[p] > 0 ? 'lost' : ''}>
                  <td>{p === obs.me ? `${name} (tu)` : name}</td>
                  <td>{obs.declarations[p]}</td>
                  <td>{obs.tricksWon[p]}</td>
                  <td>{obs.roundLivesLost[p] || '–'}</td>
                  <td>{Math.max(0, obs.lives[p])}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
        {elo && (
          <ol className="elo-changes">
            {elo
              .slice()
              .sort((a, b) => a.place - b.place)
              .map((c) => (
                <li key={c.username}>
                  <span>
                    {c.place}° {c.username}
                  </span>
                  <span>
                    {c.after} <EloDelta change={c} />
                  </span>
                </li>
              ))}
          </ol>
        )}
        {note}
        {over && <NewUnlocks rated={!!elo} />}
        <div className="modal-actions">{children}</div>
      </div>
    </div>
  );
}

/** Dorsi e tavoli sbloccati con questa partita (già salvata nello storico del dispositivo). */
function NewUnlocks({ rated }: { rated: boolean }) {
  const [unlocks, setUnlocks] = useState<Unlock[]>([]);
  // L'Elo arriva poco dopo la fine: a quel punto si ricontrolla.
  useEffect(() => {
    const found = newUnlocks(skillStats(loadRecords(), loadAccount()?.username ?? null));
    if (found.length === 0) return;
    saveUnlocks(found.map((u) => u.key));
    setUnlocks((old) => [...old, ...found]);
  }, [rated]);
  if (unlocks.length === 0) return null;
  return (
    <div className="unlocks">
      <strong>🎁 Hai sbloccato</strong>
      <ul>
        {unlocks.map(({ key, kind, item }) => (
          <li key={key}>
            {kind === 'felt' ? 'Tavolo' : 'Dorso'} {item.label} {item.emblem}
          </li>
        ))}
      </ul>
      <small className="muted">Lo trovi in Personalizza.</small>
    </div>
  );
}

function EloDelta({ change }: { change: EloChange }) {
  const d = change.after - change.before;
  return <strong className={d < 0 ? 'elo-down' : 'elo-up'}>({d < 0 ? `−${-d}` : `+${d}`})</strong>;
}
