import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CHAMPIONSHIP_MIN_PLAYERS, RANKED_MIN_PLAYERS, RoomSettings, TABLE_MAX, TABLE_MIN, minPlayers, trickWinner } from '@danilobot/engine';
import { Chat } from '../components/Chat';
import { Table } from '../components/Table';
import { RoundSummary } from '../components/RoundSummary';
import { loadAccount } from '../game/account';
import { BOT_LEVELS } from '../game/engineClient';
import { useBubbles } from '../game/useBubbles';
import { useHint } from '../game/useHint';
import { SESSION_KEY, inviteLink, useRemoteGame } from '../game/useRemoteGame';

const NAME_KEY = 'danilobot.name.v1';
/** Ultima classificata lasciata a metà: il codice è già pronto per rientrare. */
const LAST_ROOM_KEY = 'danilobot.lastRoom.v1';

const formatTime = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

interface MultiplayerProps {
  onExit: () => void;
  /** Apre la schermata di accesso, ricordando il codice della stanza. */
  onAccount: (code: string) => void;
  initialCode?: string;
  /** Si crea una partita di questo campionato. */
  championship?: RoomSettings['championship'];
  /** Entra subito nella stanza `initialCode` (si arriva da una notifica). */
  autoJoin?: boolean;
}

export function Multiplayer({ onExit, onAccount, initialCode = '', championship, autoJoin }: MultiplayerProps) {
  const remote = useRemoteGame();
  const { lobby, game } = remote;

  const code = (game ?? lobby)?.code;
  /** Al tavolo i messaggi sono fumetti; con il riepilogo davanti serve l'anteprima. */
  const atTable = !!game && (game.obs.phase === 'declare' || game.obs.phase === 'play' || !!remote.shownTrick);

  const [joining, setJoining] = useState(!!autoJoin && initialCode.length === 4 && loadAccount() !== null);
  const over = game?.obs.phase === 'gameOver';
  useEffect(() => {
    if (!joining) return;
    // Si aspetta l'eventuale rientro in una stanza precedente: una partita in corso ha la precedenza.
    const id = setTimeout(() => {
      if (lobby || (game && (!over || game.code === initialCode.toUpperCase()))) setJoining(false);
      else if (game || (!remote.busy && !localStorage.getItem(SESSION_KEY))) {
        setJoining(false);
        remote.join(initialCode, localStorage.getItem(NAME_KEY) ?? loadAccount()?.username ?? '');
      }
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joining, remote.busy, lobby, game]);

  const exit = () => {
    if (game?.settings.ranked && game.obs.phase !== 'gameOver') localStorage.setItem(LAST_ROOM_KEY, game.code);
    else localStorage.removeItem(LAST_ROOM_KEY);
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
      {(lobby || (game && game.obs.phase !== 'gameOver') || remote.busy) && !remote.connected && (
        <div className="toast muted-toast">Connessione al server…</div>
      )}
      {code && remote.chat && (
        <Chat key={code} messages={remote.chat} onSend={remote.say} showPreview={!atTable} />
      )}
      {game ? (
        <RemoteGame remote={remote} game={game} onExit={exit} />
      ) : lobby ? (
        <Lobby remote={remote} lobby={lobby} onExit={exit} />
      ) : (
        <Entry
          remote={remote}
          onExit={onExit}
          onAccount={onAccount}
          initialCode={initialCode}
          championship={championship}
        />
      )}
    </>
  );
}

type Remote = ReturnType<typeof useRemoteGame>;

function Entry({
  remote,
  onExit,
  onAccount,
  initialCode,
  championship,
}: {
  remote: Remote;
  onExit: () => void;
  onAccount: (code: string) => void;
  initialCode: string;
  championship?: RoomSettings['championship'];
}) {
  const [account] = useState(loadAccount);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? account?.username ?? '');
  const [code, setCode] = useState(() =>
    (initialCode || (localStorage.getItem(LAST_ROOM_KEY) ?? '')).toUpperCase().slice(0, 4),
  );
  const [settings, setSettings] = useState<RoomSettings>({
    // Nei campionati si aspettano persone: solo i bot indispensabili. Si cambia dalla sala d'attesa.
    numPlayers: championship ? TABLE_MIN : 4,
    hints: false,
    botLevel: 'medio',
    ...(championship && { championship }),
  });
  const saveName = () => localStorage.setItem(NAME_KEY, name);

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onExit}>
          ← Indietro
        </button>
        <h2>{championship ? championship.name : 'Multiplayer'}</h2>
      </header>

      <label className="field">
        <span>Il tuo nome</span>
        <input value={name} maxLength={16} placeholder="Nome" onChange={(e) => setName(e.target.value)} />
      </label>

      <p className="muted">
        {account ? (
          `Account: ${account.username}. Nelle partite classificate si usa il nome utente.`
        ) : (
          <>
            Per le partite classificate o di campionato serve un account.{' '}
            <button type="button" className="link inline" onClick={() => onAccount(code)}>
              Accedi o registrati
            </button>
          </>
        )}
      </p>

      {!championship && (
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
      )}

      <section className="panel">
        <h3>{championship ? 'Nuova partita di campionato' : 'Crea una stanza'}</h3>
        {championship && (
          <small className="muted">
            Servono almeno {CHAMPIONSHIP_MIN_PLAYERS} persone con account. A fine partita il risultato si aggiunge da
            solo al campionato, e chi non ne fa ancora parte ci entra. I bot non contano.
            Creando la stanza, chi nel campionato ha attivato le notifiche (dalle Impostazioni) viene avvisato.
          </small>
        )}
        <label className="field toggle">
          <input
            type="checkbox"
            checked={!!settings.ranked}
            disabled={!account}
            onChange={(e) => setSettings({ ...settings, ranked: e.target.checked })}
          />
          <span>Partita classificata (Elo)</span>
        </label>
        {settings.ranked && (
          <small className="muted">
            Solo persone con account, da {RANKED_MIN_PLAYERS} a {TABLE_MAX}. Niente suggerimenti, 3 minuti per mossa. Se esci, un
            bot gioca per te finché non rientri.
          </small>
        )}
        {!settings.ranked && (
          <>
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
          </>
        )}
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
  const ready = lobby.players.filter((p) => !p.waiting).length;
  const { ranked, championship } = lobby.settings;
  const table = Math.max(ready, lobby.settings.numPlayers);
  const bots = ranked ? 0 : table - ready;
  const missing = Math.max(0, minPlayers(lobby.settings) - ready);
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
            {p.elo !== undefined && <span className="muted">Elo {p.elo}</span>}
            {p.isHost && <span className="badge">host</span>}
            {p.waiting && <span className="muted">non ha ancora risposto</span>}
          </li>
        ))}
        {Array.from({ length: bots }, (_, i) => (
          <li key={`b${i}`} className="muted">
            Bot {i + 1} (lascia il posto a chi entra)
          </li>
        ))}
      </ul>
      {championship && <p className="muted">Partita del campionato {championship.name}</p>}
      <p className="muted">
        {ranked
          ? `Partita classificata · da ${RANKED_MIN_PLAYERS} a ${TABLE_MAX} giocatori`
          : `Persone: ${lobby.players.length}, fino a ${TABLE_MAX} · bot ${lobby.settings.botLevel} · suggerimenti ${
              lobby.settings.hints ? 'sì' : 'no'
            }`}
      </p>
      {isHost && !ranked && (
        <div className="field">
          <span>In quanti si gioca (i posti vuoti sono bot)</span>
          <div className="segmented">
            {Array.from({ length: TABLE_MAX - TABLE_MIN + 1 }, (_, i) => TABLE_MIN + i).map((n) => (
              <button
                key={n}
                type="button"
                className={table === n ? 'active' : ''}
                disabled={n < ready}
                onClick={() => remote.setPlayers(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {isHost ? (
        <button type="button" className="primary big" onClick={remote.start} disabled={missing > 0}>
          {missing > 0
            ? `Mancano ${missing} giocatori`.replace('Mancano 1 giocatori', 'Manca 1 giocatore')
            : `Inizia${ranked ? ` in ${ready}` : bots > 0 ? ` (con ${bots} bot)` : ''}`}
        </button>
      ) : (
        <p>In attesa che l'host inizi la partita…</p>
      )}
      {isHost && missing === 0 && ready < lobby.players.length && (
        <small className="muted">Se inizi ora, chi non ha ancora risposto resta fuori.</small>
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
  const bubbles = useBubbles(remote.chat);
  const peeks = game.peeks ?? [];
  const mine = peeks.filter((k) => k.from === obs.me);
  const requests = peeks.filter((k) => k.to === obs.me && !k.ok);
  const viewers = peeks.filter((k) => k.to === obs.me && k.ok);
  const secondsLeft = useCountdown(game);
  /** Chi ha già scelto di giocare ancora, mentre guardiamo il riepilogo. */
  const again = remote.lobby?.players.filter((p) => !p.waiting).map((p) => p.name) ?? [];
  const exitText = settings.ranked
    ? `Uscire? Un bot giocherà per te; puoi rientrare con il codice ${game.code}.`
    : 'Uscire? Il tuo posto verrà preso da un bot.';

  const askExit = () => (obs.phase === 'gameOver' || confirm(exitText)) && onExit();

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
          onClick={askExit}
        >
          ✕ Esci
        </button>
        <span>
          {secondsLeft !== null && playing && (
            <span className={secondsLeft <= 15 ? 'time-low' : ''}>⏱ {formatTime(secondsLeft)} · </span>
          )}
          Stanza {game.code} · Round {obs.roundIndex + 1}
        </span>
      </header>

      {playing && obs.alive[obs.me] && game.bots[obs.me] && (
        <button type="button" className="primary" onClick={remote.resume}>
          Il bot sta giocando per te: riprendi
        </button>
      )}

      <Table
        obs={obs}
        names={names}
        shownTrick={shownTrick}
        myTurn={myTurn}
        onMove={remote.move}
        hint={{ allowed: settings.hints, ...hint }}
        onRequestHint={request}
        status={status}
        bubbles={playing || shownTrick ? bubbles : undefined}
        backs={game.backs}
        spectate={{
          asked: mine.filter((k) => !k.ok).map((k) => k.to),
          shown: mine.filter((k) => k.ok).map((k) => k.to),
          onAsk: remote.askHand,
        }}
        viewers={viewers.map((k) => ({ name: names[k.from], onStop: () => remote.answerHand(k.from, false) }))}
      />

      {requests.length > 0 && (
        <div className="hand-request" role="alertdialog" aria-label="Richiesta di vedere le carte">
          <span>
            <strong>{names[requests[0].from]}</strong> è fuori e chiede di vedere le tue carte fino a fine partita
          </span>
          <div className="row">
            <button type="button" className="primary grow" onClick={() => remote.answerHand(requests[0].from, true)}>
              Mostra
            </button>
            <button type="button" className="grow" onClick={() => remote.answerHand(requests[0].from, false)}>
              No
            </button>
          </div>
        </div>
      )}

      {(obs.phase === 'roundOver' || obs.phase === 'gameOver') && !shownTrick && (
        <RoundSummary
          obs={obs}
          names={names}
          elo={game.elo}
          note={
            obs.phase === 'gameOver' && (
              <>
                {settings.championship && (
                  <p className="muted">
                    {game.champSaved
                      ? `✓ Aggiunta al campionato ${settings.championship.name}`
                      : `Partita del campionato ${settings.championship.name}`}
                  </p>
                )}
                {again.length > 0 && (
                  <p>
                    {again.join(', ')} {again.length === 1 ? 'vuole' : 'vogliono'} giocare ancora
                  </p>
                )}
              </>
            )
          }
        >
          {obs.phase === 'gameOver' ? (
            <>
              <button type="button" className="primary" onClick={remote.playAgain} disabled={remote.busy}>
                Gioca ancora
              </button>
              <button type="button" onClick={onExit}>
                {settings.championship ? 'Esci' : 'Menu'}
              </button>
            </>
          ) : isHost ? (
            <button type="button" className="primary" onClick={remote.nextRound}>
              Prossimo round{secondsLeft !== null ? ` (${formatTime(secondsLeft)})` : ''}
            </button>
          ) : (
            <span className="muted">
              {secondsLeft !== null
                ? `Prossimo round tra ${formatTime(secondsLeft)}…`
                : `In attesa che ${names[host] ?? "l'host"} avvii il prossimo round…`}
            </span>
          )}
          {/* Il riepilogo copre il tasto Esci in alto. */}
          {obs.phase === 'roundOver' && (
            <button type="button" className="link" onClick={askExit}>
              Esci
            </button>
          )}
        </RoundSummary>
      )}
    </div>
  );
}

/** Secondi rimasti secondo l'ultimo messaggio del server (null = nessun limite). */
function useCountdown(game: NonNullable<Remote['game']>): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (game.msLeft == null) {
      setLeft(null);
      return;
    }
    const end = Date.now() + game.msLeft;
    const update = () => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [game]);
  return left;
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
