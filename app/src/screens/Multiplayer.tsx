import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { RoomSettings, trickWinner } from '@danilobot/engine';
import { Table } from '../components/Table';
import { RoundSummary } from '../components/RoundSummary';
import { BOT_LEVELS } from '../game/engineClient';
import { useHint } from '../game/useHint';
import { inviteLink, useRemoteGame } from '../game/useRemoteGame';

const NAME_KEY = 'danilobot.name.v1';

export function Multiplayer({ onExit, initialCode = '' }: { onExit: () => void; initialCode?: string }) {
  const remote = useRemoteGame();
  const { lobby, game } = remote;

  const exit = () => {
    if (lobby || game) remote.leave();
    onExit();
  };

  return (
    <>
      {remote.error && (
        <div className="toast" onClick={remote.clearError}>
          {remote.error}
        </div>
      )}
      {(lobby || game || remote.busy) && !remote.connected && (
        <div className="toast muted-toast">Connessione al server…</div>
      )}
      {game ? (
        <RemoteGame remote={remote} game={game} onExit={exit} />
      ) : lobby ? (
        <Lobby remote={remote} lobby={lobby} onExit={exit} />
      ) : (
        <Entry remote={remote} onExit={onExit} initialCode={initialCode} />
      )}
    </>
  );
}

type Remote = ReturnType<typeof useRemoteGame>;

function Entry({ remote, onExit, initialCode }: { remote: Remote; onExit: () => void; initialCode: string }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [code, setCode] = useState(initialCode.toUpperCase().slice(0, 4));
  const [settings, setSettings] = useState<RoomSettings>({ numPlayers: 4, hints: false, botLevel: 'medio' });
  const saveName = () => localStorage.setItem(NAME_KEY, name);

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onExit}>
          ← Indietro
        </button>
        <h2>Multiplayer</h2>
      </header>

      <label className="field">
        <span>Il tuo nome</span>
        <input value={name} maxLength={16} placeholder="Nome" onChange={(e) => setName(e.target.value)} />
      </label>

      <section className="panel">
        <h3>Entra in una stanza</h3>
        <div className="row">
          <input
            className="code-input"
            value={code}
            maxLength={4}
            placeholder="CODICE"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <button
            type="button"
            className="primary"
            disabled={code.length !== 4 || !name.trim() || remote.busy}
            onClick={() => {
              saveName();
              remote.join(code, name);
            }}
          >
            Entra
          </button>
        </div>
      </section>

      <section className="panel">
        <h3>Crea una stanza</h3>
        <div className="field">
          <span>Giocatori (i posti vuoti saranno bot)</span>
          <div className="segmented">
            {[3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                className={settings.numPlayers === n ? 'active' : ''}
                onClick={() => setSettings({ ...settings, numPlayers: n })}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Livello dei bot</span>
          <div className="segmented">
            {BOT_LEVELS.map((l) => (
              <button
                key={l.id}
                type="button"
                className={settings.botLevel === l.id ? 'active' : ''}
                onClick={() => setSettings({ ...settings, botLevel: l.id })}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>
        <label className="field toggle">
          <input
            type="checkbox"
            checked={settings.hints}
            onChange={(e) => setSettings({ ...settings, hints: e.target.checked })}
          />
          <span>Suggerimenti permessi a tutti</span>
        </label>
        <button
          type="button"
          className="primary big"
          disabled={!name.trim() || remote.busy}
          onClick={() => {
            saveName();
            remote.create(name, settings);
          }}
        >
          Crea stanza
        </button>
      </section>
    </div>
  );
}

function Lobby({
  remote,
  lobby,
  onExit,
}: {
  remote: Remote;
  lobby: NonNullable<Remote['lobby']>;
  onExit: () => void;
}) {
  const isHost = lobby.players[lobby.you]?.isHost;
  const free = lobby.settings.numPlayers - lobby.players.length;
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onExit}>
          ← Esci
        </button>
        <h2>Stanza</h2>
      </header>
      <Invite code={lobby.code} />
      <ul className="players">
        {lobby.players.map((p, i) => (
          <li key={i}>
            {p.name}
            {i === lobby.you && ' (tu)'}
            {p.isHost && <span className="badge">host</span>}
          </li>
        ))}
        {Array.from({ length: free }, (_, i) => (
          <li key={`f${i}`} className="muted">
            posto libero → bot
          </li>
        ))}
      </ul>
      <p className="muted">
        {lobby.settings.numPlayers} giocatori · bot {lobby.settings.botLevel} · suggerimenti{' '}
        {lobby.settings.hints ? 'sì' : 'no'}
      </p>
      {isHost ? (
        <button type="button" className="primary big" onClick={remote.start}>
          Inizia{free > 0 ? ` (con ${free} bot)` : ''}
        </button>
      ) : (
        <p>In attesa che l'host inizi la partita…</p>
      )}
    </div>
  );
}

function RemoteGame({
  remote,
  game,
  onExit,
}: {
  remote: Remote;
  game: NonNullable<Remote['game']>;
  onExit: () => void;
}) {
  const { obs, names, settings, host, connected } = game;
  const shownTrick = remote.shownTrick;
  const playing = obs.phase === 'declare' || obs.phase === 'play';
  const myTurn = playing && obs.toMove === obs.me && !shownTrick;
  const version = `${obs.roundIndex}|${obs.phase}|${obs.toMove}|${obs.completedTricks.length}|${obs.trick.length}`;
  const { hint, request } = useHint(obs, version);
  const isHost = obs.me === host;

  let status: string | undefined;
  if (shownTrick) {
    const w = trickWinner(shownTrick);
    status = w === obs.me ? 'Prendi tu!' : `Prende ${names[w]}`;
  } else if (playing && obs.toMove !== obs.me) {
    status = connected[obs.toMove]
      ? `Tocca a ${names[obs.toMove]}…`
      : `${names[obs.toMove]} si è disconnesso: in attesa…`;
  }

  return (
    <div className="game">
      <header className="game-header">
        <button
          type="button"
          className="link"
          onClick={() => confirm('Uscire? Il tuo posto verrà preso da un bot.') && onExit()}
        >
          ✕ Esci
        </button>
        <span>
          Stanza {game.code} · Round {obs.roundIndex + 1}
        </span>
      </header>

      <Table
        obs={obs}
        names={names}
        shownTrick={shownTrick}
        myTurn={myTurn}
        onMove={remote.move}
        hint={{ allowed: settings.hints, ...hint }}
        onRequestHint={request}
        status={status}
      />

      {(obs.phase === 'roundOver' || obs.phase === 'gameOver') && !shownTrick && (
        <RoundSummary obs={obs} names={names}>
          {obs.phase === 'gameOver' ? (
            <button type="button" className="primary" onClick={onExit}>
              Menu
            </button>
          ) : isHost ? (
            <button type="button" className="primary" onClick={remote.nextRound}>
              Prossimo round
            </button>
          ) : (
            <span className="muted">In attesa che {names[host] ?? "l'host"} avvii il prossimo round…</span>
          )}
        </RoundSummary>
      )}
    </div>
  );
}

/** Codice, QR code e link da condividere per far entrare gli amici. */
function Invite({ code }: { code: string }) {
  const link = inviteLink(code);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: '#0f3d22', light: '#fdfaf2' } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);

  const share = async () => {
    const text = `Entra nella mia partita di DaniloBot (codice ${code})`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'DaniloBot', text, url: link });
        return;
      } catch {
        /* condivisione annullata */
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt('Copia questo link:', link);
    }
  };

  return (
    <div className="room-code">
      <span className="muted">Fai inquadrare il QR o condividi il link</span>
      {qr && <img className="qr" src={qr} alt={`QR code per entrare nella stanza ${code}`} />}
      <strong>{code}</strong>
      <button type="button" className="primary" onClick={share}>
        {copied ? 'Link copiato!' : 'Condividi link'}
      </button>
    </div>
  );
}
