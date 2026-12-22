import { FormEvent, useEffect, useState } from 'react';
import type { ChampAction, ChampGame, ChampSummary, ChampionshipView } from '@danilobot/engine';
import { loadAccount } from '../game/account';
import {
  champAction,
  createChampionship,
  fetchChampionship,
  fetchMyChampionships,
  today,
} from '../game/championships';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Campionati personalizzati con partite giocate dal vivo. */
export function Championships({
  onBack,
  onAccount,
  initialCode,
}: {
  onBack: () => void;
  onAccount: () => void;
  initialCode?: string;
}) {
  const account = loadAccount();
  const [open, setOpen] = useState<string | null>(initialCode?.toUpperCase() ?? null);

  if (account && open) return <ChampDetail code={open} me={account.username} onBack={() => setOpen(null)} />;

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Campionati</h2>
      </header>
      <p className="muted">
        Classifiche tra amici con le partite giocate dal vivo: si inseriscono a mano chi ha giocato e l'ordine di arrivo.
        Contano solo nel loro campionato, non nella classifica generale.
      </p>
      {account ? (
        <ChampList onOpen={setOpen} />
      ) : (
        <div className="panel">
          <p>Per creare un campionato o entrarci serve un account.</p>
          <button type="button" className="primary" onClick={onAccount}>
            Accedi o registrati
          </button>
        </div>
      )}
    </div>
  );
}

function ChampList({ onOpen }: { onOpen: (code: string) => void }) {
  const [list, setList] = useState<ChampSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchMyChampionships().then(setList, (e) => setError(message(e)));
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onOpen((await createChampionship(name)).code);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <>
      {error && <p className="form-error">{error}</p>}
      {!list && !error && <p className="muted">Carico…</p>}
      {list && list.length > 0 && (
        <ul className="records">
          {list.map((c) => (
            <li key={c.code}>
              <button type="button" className="link champ-open" onClick={() => onOpen(c.code)}>
                <strong>{c.name}</strong>
              </button>
              <span className="muted">
                {c.members} giocatori · {c.games} partite · creato da {c.owner}
              </span>
            </li>
          ))}
        </ul>
      )}
      {list?.length === 0 && <p className="muted">Non partecipi ancora a nessun campionato.</p>}

      <form className="panel" onSubmit={create}>
        <h3>Nuovo campionato</h3>
        <input
          className="text-input"
          value={name}
          maxLength={40}
          placeholder="Es. Natale 2026"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="primary" disabled={busy || !name.trim()}>
          Crea
        </button>
      </form>

      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          onOpen(code.trim().toUpperCase());
        }}
      >
        <h3>Entra con un codice</h3>
        <div className="row">
          <input
            className="code-input"
            value={code}
            maxLength={6}
            placeholder="CODICE"
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <button type="submit" disabled={code.trim().length !== 6}>
            Apri
          </button>
        </div>
      </form>
    </>
  );
}

type Tab = 'classifica' | 'partite' | 'giocatori' | 'impostazioni';

function ChampDetail({ code, me, onBack }: { code: string; me: string; onBack: () => void }) {
  const [c, setC] = useState<ChampionshipView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('classifica');
  const [editing, setEditing] = useState<ChampGame | 'new' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchChampionship(code).then(setC, (e) => setError(message(e)));
  }, [code]);

  /** Esegue un'azione; restituisce true se è andata a buon fine. */
  const run = async (action: ChampAction): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const next = await champAction(code, action);
      if (next === null) onBack();
      else setC(next);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <header className="page-header">
      <button type="button" className="link" onClick={editing ? () => setEditing(null) : onBack}>
        ← Indietro
      </button>
      <h2>{c?.name ?? 'Campionato'}</h2>
    </header>
  );

  if (!c) {
    return (
      <div className="page">
        {header}
        {error ? <p className="form-error">{error}</p> : <p className="muted">Carico…</p>}
      </div>
    );
  }

  const member = c.members.find((m) => m.account === me);
  const nameOf = (id: string) => c.members.find((m) => m.id === id)?.name ?? '?';

  if (editing && member) {
    return (
      <div className="page">
        {header}
        {error && <p className="form-error">{error}</p>}
        <GameEditor
          champ={c}
          game={editing === 'new' ? null : editing}
          busy={busy}
          onAddMember={(name) => run({ action: 'addMember', name })}
          onSave={async (playedAt, places, note) => {
            const ok = await run(
              editing === 'new'
                ? { action: 'addGame', playedAt, places, note }
                : { action: 'editGame', game: editing.id, playedAt, places, note },
            );
            if (ok) setEditing(null);
          }}
          onDelete={
            editing === 'new'
              ? undefined
              : async () => {
                  if (confirm('Cancellare questa partita?') && (await run({ action: 'removeGame', game: editing.id }))) {
                    setEditing(null);
                  }
                }
          }
        />
      </div>
    );
  }

  return (
    <div className="page">
      {header}
      {error && <p className="form-error">{error}</p>}

      {!member && <JoinPanel champ={c} busy={busy} onJoin={(m) => run({ action: 'join', member: m })} />}

      <div className="segmented tabs">
        {(['classifica', 'partite', 'giocatori', 'impostazioni'] as Tab[]).map((t) => (
          <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'classifica' && (
        <>
          {c.games.length === 0 ? (
            <p className="muted">Nessuna partita ancora: aggiungila da "Partite".</p>
          ) : (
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
                  {c.standings
                    .filter((s) => s.games > 0)
                    .map((s, i) => (
                      <tr key={s.member} className={s.member === member?.id ? 'mine' : ''}>
                        <td>
                          {i + 1}. {s.name}
                        </td>
                        <td>
                          {s.rating}
                          <span className="muted"> ±{s.sd}</span>
                          {s.provisional && '?'}
                        </td>
                        <td>{s.games}</td>
                        <td>{s.wins}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <small className="muted">
                Punti ricalcolati ogni volta su tutte le partite del campionato; ± indica quanto sono ancora incerti.
                {c.standings.some((s) => s.games > 0 && s.provisional) && ' ? = poche partite, punteggio provvisorio.'}
              </small>
            </>
          )}
        </>
      )}

      {tab === 'partite' && (
        <>
          {member && (
            <button type="button" className="primary" onClick={() => setEditing('new')}>
              + Aggiungi partita
            </button>
          )}
          {c.games.length === 0 && <p className="muted">Nessuna partita ancora.</p>}
          <ul className="records">
            {c.games.map((g) => (
              <li key={g.id}>
                <div className="record-head">
                  <strong>{new Date(`${g.playedAt}T12:00:00`).toLocaleDateString('it-IT')}</strong>
                  {member && (
                    <button type="button" className="link inline" onClick={() => setEditing(g)}>
                      Modifica
                    </button>
                  )}
                </div>
                <ol className="placings">
                  {g.places.map((p) => (
                    <li key={p.member} className={p.place === 1 ? 'first' : ''}>
                      <span className="place">{p.place}°</span> {nameOf(p.member)}
                    </li>
                  ))}
                </ol>
                {g.note && <div>{g.note}</div>}
                <small className="muted">
                  inserita da {g.addedBy}
                  {g.editedBy && ` · modificata da ${g.editedBy}`}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'giocatori' && <MembersTab champ={c} canEdit={!!member} busy={busy} run={run} />}

      {tab === 'impostazioni' && (
        <SettingsTab champ={c} me={me} canEdit={!!member} busy={busy} run={run} />
      )}
    </div>
  );
}

function JoinPanel({
  champ,
  busy,
  onJoin,
}: {
  champ: ChampionshipView;
  busy: boolean;
  onJoin: (member?: string) => void;
}) {
  const guests = champ.members.filter((m) => !m.account);
  return (
    <div className="panel">
      <h3>Entra nel campionato</h3>
      <p className="muted">Così puoi aggiungere e correggere le partite.</p>
      {guests.length > 0 && (
        <>
          <span>Sei già in classifica con uno di questi nomi?</span>
          <div className="chips">
            {guests.map((m) => (
              <button key={m.id} type="button" disabled={busy} onClick={() => onJoin(m.id)}>
                Sono {m.name}
              </button>
            ))}
          </div>
        </>
      )}
      <button type="button" className="primary" disabled={busy} onClick={() => onJoin()}>
        {guests.length > 0 ? 'No, entra come nuovo giocatore' : 'Entra'}
      </button>
    </div>
  );
}

function MembersTab({
  champ,
  canEdit,
  busy,
  run,
}: {
  champ: ChampionshipView;
  canEdit: boolean;
  busy: boolean;
  run: (a: ChampAction) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const gamesOf = (id: string) => champ.games.filter((g) => g.places.some((p) => p.member === id)).length;
  return (
    <>
      <ul className="players">
        {champ.members.map((m) => (
          <li key={m.id} className="member-row">
            <span className="member-name">
              {m.name}
              <small className="muted">
                {m.account ? ` · account ${m.account}` : ' · senza account'} · {gamesOf(m.id)} partite
              </small>
            </span>
            {canEdit && (
              <span className="member-actions">
                <button
                  type="button"
                  className="link inline"
                  disabled={busy}
                  onClick={() => {
                    const n = prompt('Nuovo nome', m.name);
                    if (n && n.trim() !== m.name) void run({ action: 'editMember', member: m.id, name: n });
                  }}
                >
                  Rinomina
                </button>
                {m.account && m.account !== champ.owner && (
                  <button
                    type="button"
                    className="link inline"
                    disabled={busy}
                    onClick={() =>
                      confirm(`Scollegare l'account ${m.account}? Le sue partite restano.`) &&
                      void run({ action: 'editMember', member: m.id, unlink: true })
                    }
                  >
                    Scollega
                  </button>
                )}
                {gamesOf(m.id) === 0 && m.account !== champ.owner && (
                  <button
                    type="button"
                    className="link inline danger"
                    disabled={busy}
                    onClick={() => confirm(`Togliere ${m.name}?`) && void run({ action: 'removeMember', member: m.id })}
                  >
                    Togli
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run({ action: 'addMember', name })) setName('');
          }}
        >
          <h3>Aggiungi un giocatore</h3>
          <small className="muted">
            Anche senza account: se poi se ne crea uno, entrando col codice potrà dire "sono io".
          </small>
          <div className="row">
            <input
              className="text-input"
              value={name}
              maxLength={40}
              placeholder="Nome"
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" disabled={busy || !name.trim()}>
              Aggiungi
            </button>
          </div>
        </form>
      )}
    </>
  );
}

function SettingsTab({
  champ,
  me,
  canEdit,
  busy,
  run,
}: {
  champ: ChampionshipView;
  me: string;
  canEdit: boolean;
  busy: boolean;
  run: (a: ChampAction) => Promise<boolean>;
}) {
  const [name, setName] = useState(champ.name);
  const link = `${location.origin}/?campionato=${champ.code}`;
  return (
    <>
      <div className="room-code">
        <span className="muted">Codice per entrare</span>
        <strong>{champ.code}</strong>
        <button
          type="button"
          className="link inline"
          onClick={() =>
            navigator.share
              ? navigator.share({ title: champ.name, url: link }).catch(() => undefined)
              : navigator.clipboard?.writeText(link)
          }
        >
          Condividi il link
        </button>
      </div>
      <small className="muted">Creato da {champ.owner}.</small>
      {canEdit && (
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ action: 'rename', name });
          }}
        >
          <h3>Nome del campionato</h3>
          <div className="row">
            <input className="text-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={busy || !name.trim() || name === champ.name}>
              Salva
            </button>
          </div>
        </form>
      )}
      {champ.owner === me && (
        <button
          type="button"
          className="danger-btn"
          disabled={busy}
          onClick={() =>
            confirm(`Eliminare "${champ.name}" con tutte le sue partite? Non si può annullare.`) &&
            void run({ action: 'delete' })
          }
        >
          Elimina campionato
        </button>
      )}
    </>
  );
}

/** Inserimento o correzione di una partita: chi ha giocato e in che ordine è arrivato. */
function GameEditor({
  champ,
  game,
  busy,
  onSave,
  onDelete,
  onAddMember,
}: {
  champ: ChampionshipView;
  game: ChampGame | null;
  busy: boolean;
  onSave: (playedAt: string, places: { member: string; place: number }[], note: string) => void;
  onDelete?: () => void;
  onAddMember: (name: string) => Promise<boolean>;
}) {
  const [playedAt, setPlayedAt] = useState(game?.playedAt ?? today());
  const [places, setPlaces] = useState<{ member: string; place: number }[]>(game?.places ?? []);
  const [note, setNote] = useState(game?.note ?? '');
  const [newName, setNewName] = useState('');
  const k = places.length;

  const toggle = (id: string) =>
    setPlaces((ps) =>
      ps.some((p) => p.member === id) ? ps.filter((p) => p.member !== id) : [...ps, { member: id, place: ps.length + 1 }],
    );
  const setPlace = (id: string, place: number) =>
    setPlaces((ps) => ps.map((p) => (p.member === id ? { ...p, place } : p)));
  const onlyWinner = (id: string) =>
    setPlaces((ps) => ps.map((p) => ({ ...p, place: p.member === id ? 1 : 2 })));
  const nameOf = (id: string) => champ.members.find((m) => m.id === id)?.name ?? '?';
  const sorted = places.slice().sort((a, b) => a.place - b.place);

  return (
    <form
      className="game-editor"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(playedAt, places, note);
      }}
    >
      <h3>{game ? 'Correggi la partita' : 'Nuova partita'}</h3>
      <label className="field">
        <span>Giorno</span>
        <input type="date" className="text-input" value={playedAt} onChange={(e) => setPlayedAt(e.target.value)} />
      </label>

      <div className="field">
        <span>Chi ha giocato</span>
        <div className="chips">
          {champ.members.map((m) => (
            <button
              key={m.id}
              type="button"
              className={places.some((p) => p.member === m.id) ? 'active' : ''}
              onClick={() => toggle(m.id)}
            >
              {m.name}
            </button>
          ))}
        </div>
        <div className="row">
          <input
            className="text-input"
            value={newName}
            maxLength={40}
            placeholder="Manca qualcuno? Aggiungilo"
            onChange={(e) => setNewName(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || !newName.trim()}
            onClick={async () => {
              if (await onAddMember(newName)) setNewName('');
            }}
          >
            Aggiungi
          </button>
        </div>
      </div>

      {k > 0 && (
        <div className="field">
          <span>Ordine di arrivo</span>
          <small className="muted">Stesso numero = pari merito. "Solo il vincitore" mette tutti gli altri secondi a pari merito.</small>
          <ul className="players">
            {sorted.map((p) => (
              <li key={p.member} className="member-row">
                <select
                  className="place-select"
                  value={p.place}
                  aria-label={`Piazzamento di ${nameOf(p.member)}`}
                  onChange={(e) => setPlace(p.member, Number(e.target.value))}
                >
                  {Array.from({ length: k }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}°
                    </option>
                  ))}
                </select>
                <span className="member-name">{nameOf(p.member)}</span>
                <button type="button" className="link inline" onClick={() => onlyWinner(p.member)}>
                  Solo il vincitore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <label className="field">
        <span>Nota (facoltativa)</span>
        <input className="text-input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </label>

      <button type="submit" className="primary" disabled={busy || k < 2}>
        {game ? 'Salva le correzioni' : 'Salva la partita'}
      </button>
      {onDelete && (
        <button type="button" className="danger-btn" disabled={busy} onClick={onDelete}>
          Cancella la partita
        </button>
      )}
    </form>
  );
}
