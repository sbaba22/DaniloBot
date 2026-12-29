import { useEffect, useState } from 'react';
import type { GameRecord } from '@danilobot/engine';
import { fetchMyRecords, loadAccount } from '../game/account';
import { deleteRecord, loadRecords } from '../game/records';
import { Stats } from './Stats';

/**
 * Storico: le partite salvate su questo dispositivo (contro i bot e
 * multiplayer giocate da qui) più, con l'accesso fatto, quelle online
 * del proprio account giocate da altri dispositivi.
 */
export function Records({ onBack }: { onBack: () => void }) {
  const account = loadAccount();
  const [tab, setTab] = useState<'games' | 'stats'>('games');
  const [records, setRecords] = useState<GameRecord[]>(loadRecords);
  const [online, setOnline] = useState<{ status: 'off' | 'loading' | 'ok' | 'error'; list: GameRecord[] }>({
    status: account ? 'loading' : 'off',
    list: [],
  });

  useEffect(() => {
    if (!account) return;
    fetchMyRecords().then(
      (list) => setOnline({ status: 'ok', list }),
      () => setOnline({ status: 'error', list: [] }),
    );
  }, []);

  const localIds = new Set(records.map((r) => r.id));
  const all = [...records, ...online.list.filter((r) => !localIds.has(r.id))].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt),
  );

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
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
        <h2>Storico e statistiche</h2>
      </header>
      <div className="segmented">
        <button type="button" className={tab === 'games' ? 'active' : ''} onClick={() => setTab('games')}>
          Partite
        </button>
        <button type="button" className={tab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>
          Statistiche
        </button>
      </div>
      <p className="muted">
        {account
          ? `Le partite giocate su questo dispositivo e quelle online dell'account ${account.username}.`
          : "Le partite giocate su questo dispositivo. Accedi al tuo account per vedere anche quelle online giocate da altri dispositivi."}
      </p>
      {online.status === 'loading' && <p className="muted">Carico le partite online…</p>}
      {online.status === 'error' && <p className="muted">Partite online non disponibili ora (sei offline?).</p>}
      {tab === 'stats' && <Stats records={all} username={account?.username ?? null} />}
      {tab === 'games' && all.length === 0 && online.status !== 'loading' && <p className="muted">Nessuna partita ancora.</p>}
      {tab === 'games' && all.length > 0 && (
        <button type="button" onClick={exportJson}>
          Esporta (JSON)
        </button>
      )}
      {tab === 'games' && (
        <ul className="records">
          {all.map((r) => (
            <RecordItem key={r.id} r={r}>
              {localIds.has(r.id) && (
                <button
                  type="button"
                  className="link danger"
                  onClick={() => {
                    if (confirm('Eliminare questa partita dallo storico di questo dispositivo?')) {
                      deleteRecord(r.id);
                      setRecords(loadRecords());
                    }
                  }}
                >
                  Elimina
                </button>
              )}
            </RecordItem>
          ))}
        </ul>
      )}
    </div>
  );
}

function modeLabel(r: GameRecord): string {
  if (r.mode === 'bots') return 'contro bot';
  if (r.tags.includes('classificata')) return 'classificata';
  return r.mode;
}

function RecordItem({ r, children }: { r: GameRecord; children?: React.ReactNode }) {
  return (
    <li>
      <div className="record-head">
        <strong>{new Date(r.startedAt).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}</strong>
        <span className="muted">{modeLabel(r)}</span>
      </div>
      <div>{r.players.map((p) => p.name).join(', ')}</div>
      <div className="muted">
        {r.rounds.length} round · {r.winner !== null ? `vince ${r.players[r.winner].name}` : 'non finita'}
      </div>
      {children}
    </li>
  );
}
