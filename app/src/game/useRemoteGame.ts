import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAccount } from './account';
import { saveRecord } from './records';
import type { ClientMessage, Move, PlayedCard, RoomSettings, ServerMessage } from '@danilobot/engine';

type LobbyMsg = Extract<ServerMessage, { t: 'lobby' }>;
type GameMsg = Extract<ServerMessage, { t: 'game' }>;

export const SESSION_KEY = 'danilobot.session.v1';
const TRICK_PAUSE_MS = 1400;

interface Session {
  code: string;
  token: string;
}

function loadSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function roomUrl(code: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws?room=${encodeURIComponent(code)}`;
}

/** Link da condividere per entrare direttamente in una stanza. */
export function inviteLink(code: string): string {
  return `${location.origin}/?stanza=${code}`;
}

/**
 * Connessione a una stanza multiplayer. Si collega solo quando serve (crea,
 * entra o rientra) e si riconnette da sola se la linea cade.
 */
export function useRemoteGame() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lobby, setLobby] = useState<LobbyMsg | null>(null);
  const [game, setGame] = useState<GameMsg | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shownTrick, setShownTrick] = useState<PlayedCard[] | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const gameRef = useRef<GameMsg | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);
  const pendingCreateRef = useRef<{ name: string; settings: RoomSettings; attempts: number } | null>(null);

  const reset = () => {
    setLobby(null);
    setGame(null);
    gameRef.current = null;
  };

  const handleMessage = useCallback((msg: ServerMessage) => {
    switch (msg.t) {
      case 'joined':
        localStorage.setItem(SESSION_KEY, JSON.stringify({ code: msg.code, token: msg.token }));
        pendingCreateRef.current = null;
        setBusy(false);
        setError(null);
        break;
      case 'lobby':
        setLobby(msg);
        setGame(null);
        gameRef.current = null;
        break;
      case 'game': {
        // A partita finita il server manda il registro: resta nello storico di questo dispositivo.
        if (msg.record) saveRecord(msg.record);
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
        if (/rientrare|non trovata/.test(msg.message)) {
          localStorage.removeItem(SESSION_KEY);
          wsRef.current?.close();
        }
        setBusy(false);
        setError(msg.message);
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
        ws.send(JSON.stringify(first));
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
      setError('Server non raggiungibile: controlla la connessione');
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
      wsRef.current?.close();
    };
  }, [open]);

  const send = (msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setError('Connessione persa, riprovo…');
  };

  return {
    connected,
    busy,
    lobby,
    game,
    error,
    shownTrick,
    clearError: () => setError(null),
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
    move: (move: Move) => send({ t: 'move', move }),
    nextRound: () => send({ t: 'nextRound' }),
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
