import type { EloChange, Observation } from '@danilobot/engine';
import type { ReactNode } from 'react';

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
        <div className="modal-actions">{children}</div>
      </div>
    </div>
  );
}

function EloDelta({ change }: { change: EloChange }) {
  const d = change.after - change.before;
  return <strong className={d < 0 ? 'elo-down' : 'elo-up'}>({d < 0 ? `−${-d}` : `+${d}`})</strong>;
}
