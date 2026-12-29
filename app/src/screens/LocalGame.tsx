import { useState } from 'react';
import { revealHands, trickWinner } from '@danilobot/engine';
import { Table } from '../components/Table';
import { RoundSummary } from '../components/RoundSummary';
import { HUMAN, LocalGameConfig, useLocalGame } from '../game/useLocalGame';
import { useHint } from '../game/useHint';

export function LocalGame({
  config,
  onExit,
  onRestart,
}: {
  config: LocalGameConfig;
  onExit: () => void;
  onRestart: () => void;
}) {
  const game = useLocalGame(config);
  const { state, obs, names, shownTrick, myTurn, version } = game;
  const { hint, request } = useHint(obs, version);

  /** Da eliminato: i bot mostrano sempre le carte a chi le chiede. */
  const [shown, setShown] = useState<number[]>([]);

  let status: string | undefined;
  if (shownTrick) {
    const w = trickWinner(shownTrick);
    status = w === HUMAN ? 'Prendi tu!' : `Prende ${names[w]}`;
  } else if ((state.phase === 'declare' || state.phase === 'play') && state.toMove !== HUMAN) {
    status = `Tocca a ${names[state.toMove]}…`;
  }

  return (
    <div className="game">
      <header className="game-header">
        <button type="button" className="link" onClick={onExit}>
          ✕ Esci
        </button>
        <span>Round {state.roundIndex + 1}</span>
      </header>

      <Table
        obs={obs.alive[HUMAN] ? obs : revealHands(obs, state, shown)}
        names={names}
        shownTrick={shownTrick}
        myTurn={myTurn}
        onMove={game.playHuman}
        hint={{ allowed: config.hints, ...hint }}
        onRequestHint={request}
        status={status}
        spectate={{ asked: [], shown, onAsk: (p) => setShown([...shown, p]) }}
      />

      {(state.phase === 'roundOver' || state.phase === 'gameOver') && !shownTrick && (
        <RoundSummary obs={obs} names={names}>
          {state.phase === 'roundOver' ? (
            <button type="button" className="primary" onClick={game.goToNextRound}>
              Prossimo round
            </button>
          ) : (
            <>
              <button type="button" className="primary" onClick={onRestart}>
                Nuova partita
              </button>
              <button type="button" onClick={onExit}>
                Menu
              </button>
            </>
          )}
        </RoundSummary>
      )}
    </div>
  );
}
