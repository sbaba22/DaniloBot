import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAccount } from './account';
import { getBack } from './appearance';
import { saveRecord } from './records';
import type { ChatMessage, ClientMessage, Move, PlayedCard, RoomSettings, ServerMessage } from '@danilobot/engine';

type LobbyMsg = Extract<ServerMessage, { t: 'lobby' }>;
type GameMsg = Extract<ServerMessage, { t: 'game' }>;

export const SESSION_KEY = 'danilobot.session.v1';
const TRICK_PAUSE_MS = 1700;
/** Dopo quanto spariscono da soli i messaggi di errore. */
const ERROR_MS = 4000;

interface Session {
  code: string;
  token: string;
  /** Eravamo in sala d'attesa: se il posto si è liberato (telefono bloccato), si rientra da capo. */
  lobby?: { name: string; at: number };
}

/** Oltre questo tempo non si torna da soli in una vecchia sala d'attesa. */
const LOBBY_RETURN_MS = 30 * 60 * 1000;

function loadSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** Segna se siamo in sala d'attesa (con che nome) o in partita. */
function markLobby(name: string | null): void {
  const s = loadSession();
  if (!s || (!name && !s.lobby)) return;
  const next: Session = { code: s.code, token: s.token, ...(name && { lobby: { name, at: Date.now() } }) };
  localStorage.setItem(SESSION_KEY, JSON.stringify(next));
}

function roomUrl(code: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws?room=${encodeURIComponent(code)}`;
}

/** Link da condividere per entrare direttamente in una stanza. */
export function inviteLink(code: string): string {
  return `${location.origin}/?stanza=${code}`;
}

/** Chi entra in una stanza dice anche quale dorso ha scelto. */
const encode = (msg: ClientMessage): string =>
  JSON.stringify(msg.t === 'create' || msg.t === 'join' || msg.t === 'rejoin' ? { ...msg, back: getBack() } : msg);

/**
 * Connessione a una stanza multiplayer. Si collega solo quando serve (crea,
 * entra o rientra) e si riconnette da sola se la linea cade.
 */
export function useRemoteGame() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lobby, setLobby] = useState<LobbyMsg | null>(null);
  const [game, setGame] = useState<GameMsg | null>(null);
  /** null finché non arriva dal server. */
  const [chat, setChat] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shownTrick, setShownTrick] = useState<PlayedCard[] | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const gameRef = useRef<GameMsg | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);
  const pendingCreateRef = useRef<{ name: string; settings: RoomSettings; attempts: number } | null>(null);

  const showError = (text: string | null) => {
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = text ? setTimeout(() => setError(null), ERROR_MS) : null;
    setError(text);
  };

  const reset = () => {
    setLobby(null);
    setGame(null);
    setChat(null);
    gameRef.current = null;
  };

  const handleMessage = useCallback((msg: ServerMessage) => {
    switch (msg.t) {
      case 'joined':
        localStorage.setItem(SESSION_KEY, JSON.stringify({ code: msg.code, token: msg.token }));
        pendingCreateRef.current = null;
        setBusy(false);
        showError(null);
        break;
      case 'lobby':
        setLobby(msg);
        // Qualcuno vuole giocare ancora: finché non rispondiamo resta il riepilogo.
        if (msg.players[msg.you]?.waiting && gameRef.current) break;
        markLobby(msg.players[msg.you]?.name ?? null);
        setGame(null);
        gameRef.current = null;
        break;
      case 'game': {
        // A partita finita il server manda il registro: resta nello storico di questo dispositivo.
        if (msg.record) saveRecord({ ...msg.record, me: msg.obs.me });
        markLobby(null);
        const prev = gameRef.current;
        if (
          prev &&
          prev.obs.roundIndex === msg.obs.roundIndex &&
          msg.obs.completedTricks.length > prev.obs.completedTricks.length
        ) {
          setShownTrick(msg.obs.completedTricks[msg.obs.completedTricks.length - 1]);
          setTimeout(() => setShownTrick(null), TRICK_PAUSE_MS);
        }
        gameRef.current = msg;
        setGame(msg);
        setLobby(null);
        break;
      }
      case 'chat':
        setChat(msg.messages);
        break;
      case 'left':
        localStorage.removeItem(SESSION_KEY);
        reset();
        break;
      case 'error': {
        const pending = pendingCreateRef.current;
        if (pending && /già in uso/.test(msg.message) && pending.attempts < 3) {
          pending.attempts++;
          void startCreate();
          return;
        }
        const back = loadSession();
        if (/rientrare/.test(msg.message) && back?.lobby && Date.now() - back.lobby.at < LOBBY_RETURN_MS) {
          localStorage.removeItem(SESSION_KEY);
          open(back.code, { t: 'join', name: back.lobby.name, session: loadAccount()?.session });
          return;
        }
        // Rientro non riuscito (partita iniziata, stanza piena): non c'è più una sala d'attesa da mostrare.
        if (!back && !gameRef.current) reset();
        const over = gameRef.current?.obs.phase === 'gameOver';
        setBusy(false);
        if (/senza di te/.test(msg.message)) {
          localStorage.removeItem(SESSION_KEY);
          setLobby(null);
        }
        if (/rientrare|non trovata/.test(msg.message)) {
          localStorage.removeItem(SESSION_KEY);
          wsRef.current?.close();
          // A partita finita si resta sul riepilogo: "Gioca ancora" rientra da capo.
          if (over) setLobby(null);
          else reset();
          if (over && /rientrare/.test(msg.message)) break;
        }
        showError(msg.message);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Apre la connessione alla stanza e invia `first` appena pronta. */
  const open = useCallback(
    (code: string, first: ClientMessage) => {
      if (retryRef.current) clearTimeout(retryRef.current);
      const old = wsRef.current;
      if (old) {
        old.onclose = null;
        old.close();
      }
      const ws = new WebSocket(roomUrl(code));
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        ws.send(encode(first));
      };
      ws.onmessage = (e) => handleMessage(JSON.parse(e.data) as ServerMessage);
      ws.onerror = () => setBusy(false);
      ws.onclose = () => {
        setConnected(false);
        if (wsRef.current !== ws || unmountedRef.current) return;
        // Se eravamo in una stanza, riprova a rientrare.
        const session = loadSession();
        if (session) retryRef.current = setTimeout(() => open(session.code, { t: 'rejoin', token: session.token }), 1500);
      };
    },
    [handleMessage],
  );

  async function startCreate() {
    const pending = pendingCreateRef.current;
    if (!pending) return;
    try {
      const res = await fetch('/api/new-room');
      const { code } = (await res.json()) as { code: string };
      open(code, { t: 'create', name: pending.name, settings: pending.settings, session: loadAccount()?.session });
    } catch {
      setBusy(false);
      showError('Server non raggiungibile: controlla la connessione');
    }
  }

  // All'avvio: se c'era una partita in corso, rientra.
  useEffect(() => {
    unmountedRef.current = false;
    const session = loadSession();
    if (session) {
      setBusy(true);
      open(session.code, { t: 'rejoin', token: session.token });
    }
    return () => {
      unmountedRef.current = true;
      if (retryRef.current) clearTimeout(retryRef.current);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
      wsRef.current?.close();
    };
  }, [open]);

  /** Restituisce false se in questo momento non siamo collegati. */
  const send = (msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(encode(msg));
      return true;
    }
    showError('Connessione persa, riprovo…');
    return false;
  };

  return {
    connected,
    busy,
    lobby,
    game,
    chat,
    error,
    shownTrick,
    clearError: () => showError(null),
    create: (name: string, settings: RoomSettings) => {
      setBusy(true);
      pendingCreateRef.current = { name, settings, attempts: 0 };
      void startCreate();
    },
    join: (code: string, name: string) => {
      setBusy(true);
      open(code.toUpperCase(), { t: 'join', name, session: loadAccount()?.session });
    },
    start: () => send({ t: 'start' }),
    setPlayers: (numPlayers: number) => send({ t: 'players', numPlayers }),
    move: (move: Move) => send({ t: 'move', move }),
    nextRound: () => send({ t: 'nextRound' }),
    say: (text: string) => send({ t: 'chat', text }),
    askHand: (seat: number) => send({ t: 'askHand', seat }),
    answerHand: (seat: number, ok: boolean) => send({ t: 'answerHand', seat, ok }),
    /** Un'altra partita nella stessa stanza; se nel frattempo il posto è andato perso, si rientra. */
    playAgain: () => {
      if (!game) return;
      if (loadSession()) {
        send({ t: 'again' });
        return;
      }
      setBusy(true);
      open(game.code, { t: 'join', name: game.names[game.obs.me], session: loadAccount()?.session });
    },
    /** Riprende il posto che il bot sta tenendo per noi. */
    resume: () => {
      const session = loadSession();
      if (session) send({ t: 'rejoin', token: session.token });
    },
    leave: () => {
      send({ t: 'leave' });
      localStorage.removeItem(SESSION_KEY);
      const ws = wsRef.current;
      wsRef.current = null;
      setTimeout(() => ws?.close(), 300);
      reset();
    },
  };
}
