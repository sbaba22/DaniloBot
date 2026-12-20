import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  GameState,
  Move,
  PlayedCard,
  applyMove,
  mulberry32,
  newGame,
  nextRound,
  observe,
} from '@danilobot/engine';
import { BotLevel, botMove } from './engineClient';
import { GameRecord, newRecord, roundRecord } from '@danilobot/engine';
import { saveRecord } from './records';

export interface LocalGameConfig {
  numPlayers: number;
  level: BotLevel;
  hints: boolean;
  name: string;
}

export const HUMAN = 0;
/** Tempi dell'animazione (modificabili nei test). */
export const timing = { botDelayMs: 550, trickPauseMs: 1400 };

export function useLocalGame(config: LocalGameConfig) {
  const rngRef = useRef(mulberry32((Math.random() * 2 ** 32) >>> 0));
  const stateRef = useRef<GameState | null>(null);
  const recordRef = useRef<GameRecord | null>(null);
  const handsRef = useRef<number[][]>([]);
  const busyRef = useRef(false);
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const [shownTrick, setShownTrick] = useState<PlayedCard[] | null>(null);

  const names = [config.name || 'Tu', ...Array.from({ length: config.numPlayers - 1 }, (_, i) => `Bot ${i + 1}`)];

  if (stateRef.current === null) {
    const rng = rngRef.current;
    const state = newGame(config.numPlayers, rng, { dealer: Math.floor(rng() * config.numPlayers) });
    stateRef.current = state;
    handsRef.current = state.hands.map((h) => h.slice());
    recordRef.current = newRecord(
      'bots',
      names.map((name, i) =>
        i === HUMAN ? { name, kind: 'human' } : { name, kind: 'bot', botLevel: config.level },
      ),
    );
  }
  const state = stateRef.current;

  const apply = useCallback((move: Move) => {
    const s = stateRef.current!;
    applyMove(s, move);
    if (move.type === 'play' && s.trick.length === 0) {
      setShownTrick(s.completedTricks[s.completedTricks.length - 1]);
      setTimeout(() => setShownTrick(null), timing.trickPauseMs);
    }
    if (s.phase === 'roundOver' || s.phase === 'gameOver') {
      const rec = recordRef.current!;
      rec.rounds.push(roundRecord(s, handsRef.current));
      if (s.phase === 'gameOver') {
        rec.winner = s.winner;
        rec.endedAt = new Date().toISOString();
      }
      saveRecord(rec);
    }
    bump();
  }, []);

  // Turno dei bot
  useEffect(() => {
    const s = stateRef.current!;
    if (shownTrick || busyRef.current) return;
    if (s.phase !== 'declare' && s.phase !== 'play') return;
    if (s.toMove === HUMAN) return;
    busyRef.current = true;
    const player = s.toMove;
    let fired = false;
    const timer = setTimeout(async () => {
      fired = true;
      try {
        const move = await botMove(observe(s, player), config.level);
        if (stateRef.current === s && s.toMove === player) apply(move);
      } finally {
        busyRef.current = false;
        bump();
      }
    }, timing.botDelayMs);
    return () => {
      if (!fired) {
        clearTimeout(timer);
        busyRef.current = false;
      }
    };
  }, [version, shownTrick, apply, config.level]);

  const playHuman = useCallback(
    (move: Move) => {
      const s = stateRef.current!;
      if (s.toMove !== HUMAN || shownTrick) return;
      apply(move);
    },
    [apply, shownTrick],
  );

  const goToNextRound = useCallback(() => {
    const s = stateRef.current!;
    if (s.phase !== 'roundOver') return;
    nextRound(s, rngRef.current);
    handsRef.current = s.hands.map((h) => h.slice());
    bump();
  }, []);

  return {
    state,
    obs: observe(state, HUMAN),
    names,
    shownTrick,
    myTurn: state.toMove === HUMAN && !shownTrick && (state.phase === 'declare' || state.phase === 'play'),
    playHuman,
    goToNextRound,
    version,
  };
}
