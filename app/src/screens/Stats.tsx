import { useState } from 'react';
import { type GameRecord, type RoundStats, personalStats } from '@danilobot/engine';

const FILTERS = [
  { id: 'all', label: 'Tutte' },
  { id: 'online', label: 'Con amici' },
  { id: 'bots', label: 'Contro bot' },
] as const;

const percent = (n: number, of: number) => (of === 0 ? '–' : `${Math.round((100 * n) / of)}%`);
const decimal = (x: number) => x.toFixed(2).replace('.', ',');
const average = (s: RoundStats) => (s.rounds === 0 ? '–' : decimal(s.livesLost / s.rounds));

/** Statistiche di chi usa il dispositivo (o del suo account), calcolate dallo storico. */
export function Stats({ records, username }: { records: GameRecord[]; username: string | null }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const s = personalStats(
    records.filter((r) => filter === 'all' || (r.mode === 'bots') === (filter === 'bots')),
    username,
  );
  const wrong = s.tooFew + s.tooMany;
  return (
    <>
      <div className="segmented">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className={filter === f.id ? 'active' : ''} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>

      {s.total.rounds === 0 ? (
        <p className="muted">Ancora nessun round da contare.</p>
      ) : (
        <>
          <dl className="stat-tiles">
            <Tile label="Partite finite" value={String(s.games)} />
            <Tile label="Vittorie" value={String(s.wins)} note={percent(s.wins, s.games)} />
            <Tile
              label="Piazzamento medio"
              value={s.averagePlace === null ? '–' : `${s.averagePlace.toFixed(1).replace('.', ',')}°`}
            />
            <Tile
              label="Dichiarazioni esatte"
              value={percent(s.total.exact, s.total.rounds)}
              note={`${s.total.exact} round su ${s.total.rounds}`}
            />
          </dl>

          {wrong > 0 && (
            <section className="panel">
              <h3>Quando sbagli</h3>
              <p className="stat-line">
                Fai meno prese di quelle dichiarate <strong>{percent(s.tooFew, wrong)}</strong>
              </p>
              <p className="stat-line">
                Ne fai di più <strong>{percent(s.tooMany, wrong)}</strong>
              </p>
            </section>
          )}

          <section className="panel">
            <h3>Per numero di carte</h3>
            <table className="summary">
              <thead>
                <tr>
                  <th>Carte</th>
                  <th>Round</th>
                  <th>Esatte</th>
                  <th>Vite perse in media</th>
                </tr>
              </thead>
              <tbody>
                {s.byCards.map((c) => (
                  <tr key={c.cards}>
                    <td>{c.cards}</td>
                    <td>{c.rounds}</td>
                    <td>{percent(c.exact, c.rounds)}</td>
                    <td>{average(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {s.rivals.length > 0 && (
            <section className="panel">
              <h3>Contro gli amici</h3>
              <table className="summary">
                <thead>
                  <tr>
                    <th></th>
                    <th>Partite</th>
                    <th>Arrivi prima</th>
                    <th>Arrivi dopo</th>
                  </tr>
                </thead>
                <tbody>
                  {s.rivals.map((r) => (
                    <tr key={r.name}>
                      <td>{r.name}</td>
                      <td>{r.games}</td>
                      <td>{r.ahead}</td>
                      <td>{r.behind}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <small className="muted">Solo chi giocava con un account.</small>
            </section>
          )}
        </>
      )}
    </>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="panel stat-tile">
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        {note && <small className="muted">{note}</small>}
      </dd>
    </div>
  );
}
