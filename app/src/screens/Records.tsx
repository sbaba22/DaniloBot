import { useEffect, useState } from 'react';
import type { GameRecord } from '@danilobot/engine';
import { deleteRecord, loadRecords } from '../game/records';

export function Records({ onBack }: { onBack: () => void }) {
  const [records, setRecords] = useState<GameRecord[]>(loadRecords);
  const [serverRecords, setServerRecords] = useState<GameRecord[] | null>(null);

  useEffect(() => {
    fetch('/api/records')
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => Array.isArray(list) && setServerRecords(list))
      .catch(() => setServerRecords(null));
  }, []);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `danilobot-partite-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Storico partite</h2>
      </header>
      {serverRecords && serverRecords.length > 0 && (
        <>
          <h3>Partite multiplayer (server)</h3>
          <ul className="records">
            {serverRecords.map((r) => (
              <RecordItem key={r.id} r={r} />
            ))}
          </ul>
        </>
      )}
      <h3>Su questo dispositivo</h3>
      {records.length === 0 && <p className="muted">Nessuna partita ancora.</p>}
      {records.length > 0 && (
        <button type="button" onClick={exportJson}>
          Esporta (JSON)
        </button>
      )}
      <ul className="records">
        {records.map((r) => (
          <RecordItem key={r.id} r={r}>
            <button
              type="button"
              className="link danger"
              onClick={() => {
                if (confirm('Eliminare questa partita dallo storico?')) {
                  deleteRecord(r.id);
                  setRecords(loadRecords());
                }
              }}
            >
              Elimina
            </button>
          </RecordItem>
        ))}
      </ul>
    </div>
  );
}

function RecordItem({ r, children }: { r: GameRecord; children?: React.ReactNode }) {
  return (
    <li>
      <div className="record-head">
        <strong>{new Date(r.startedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}</strong>
        <span className="muted">{r.mode === 'bots' ? 'contro bot' : r.mode}</span>
      </div>
      <div>{r.players.map((p) => p.name).join(', ')}</div>
      <div className="muted">
        {r.rounds.length} round · {r.winner !== null ? `vince ${r.players[r.winner].name}` : 'non finita'}
      </div>
      {children}
    </li>
  );
}
