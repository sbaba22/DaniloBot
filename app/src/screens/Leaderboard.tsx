import { useEffect, useState } from 'react';
import { PROVISIONAL_GAMES, type PublicAccount } from '@danilobot/engine';
import { fetchLeaderboard, loadAccount } from '../game/account';

export function Leaderboard({ onBack }: { onBack: () => void }) {
  const [list, setList] = useState<PublicAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = loadAccount()?.username;

  useEffect(() => {
    fetchLeaderboard()
      .then(setList)
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Classifica</h2>
      </header>
      {error && <p className="form-error">{error}</p>}
      {!list && !error && <p className="muted">Carico…</p>}
      {list?.length === 0 && <p className="muted">Nessuna partita classificata ancora.</p>}
      {list && list.length > 0 && (
        <>
          <table className="summary leaderboard">
            <thead>
              <tr>
                <th></th>
                <th>Punti</th>
                <th>Partite</th>
                <th>Vittorie</th>
              </tr>
            </thead>
            <tbody>
              {list.map((a, i) => (
                <tr key={a.username} className={a.username === me ? 'mine' : ''}>
                  <td>
                    {i + 1}. {a.username}
                  </td>
                  <td>
                    {a.elo}
                    <span className="muted"> ±{a.sd}</span>
                    {a.games < PROVISIONAL_GAMES && '?'}
                  </td>
                  <td>{a.games}</td>
                  <td>{a.wins}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small className="muted">
            Punti ricalcolati ogni volta su tutte le partite classificate: contano tutte allo stesso modo, e battere
            chi poi si rivela forte vale di più. Si parte da 1000; ± indica quanto il punteggio è ancora incerto.
            {list.some((a) => a.games < PROVISIONAL_GAMES) &&
              ` ? = meno di ${PROVISIONAL_GAMES} partite: punteggio provvisorio.`}
          </small>
        </>
      )}
    </div>
  );
}
