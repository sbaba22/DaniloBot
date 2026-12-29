import { useEffect, useState } from 'react';
import type { RoomSettings } from '@danilobot/engine';
import { SuitIcon } from './components/Card';
import { loadAccount } from './game/account';
import { BOT_LEVELS, BotLevel } from './game/engineClient';
import { syncPush } from './game/push';
import { LocalGameConfig } from './game/useLocalGame';
import { Account } from './screens/Account';
import { Championships } from './screens/Championships';
import { Customize } from './screens/Customize';
import { Leaderboard } from './screens/Leaderboard';
import { LocalGame } from './screens/LocalGame';
import { Multiplayer } from './screens/Multiplayer';
import { Records } from './screens/Records';
import { Settings } from './screens/Settings';

type Screen =
  | { name: 'home' }
  | { name: 'setup' }
  | { name: 'game'; config: LocalGameConfig; key: number }
  | { name: 'multiplayer'; code?: string; autoJoin?: boolean; championship?: RoomSettings['championship'] }
  | { name: 'account'; returnCode?: string; returnTo?: Screen }
  | { name: 'championships'; code?: string }
  | { name: 'leaderboard' }
  | { name: 'customize' }
  | { name: 'settings' }
  | { name: 'records' };

const SETTINGS_KEY = 'danilobot.settings.v1';
const SESSION_KEY = 'danilobot.session.v1';

function loadSettings(): LocalGameConfig {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    if (s) return s;
  } catch {
    /* ignora */
  }
  return { numPlayers: 4, level: 'medio', hints: true, name: '' };
}

export default function App() {
  // Se c'era una partita multiplayer in corso, si rientra direttamente.
  const [screen, setScreen] = useState<Screen>(() => {
    // Link di invito (?stanza=CODICE) o partita multiplayer in corso: si va al multiplayer.
    const params = new URLSearchParams(location.search);
    const code = params.get('stanza');
    if (code) {
      history.replaceState(null, '', '/');
      // Da una notifica (&entra=1) si entra subito, senza passare dalla schermata del codice.
      return { name: 'multiplayer', code, autoJoin: params.has('entra') };
    }
    // Link di un campionato (?campionato=CODICE)
    const champ = params.get('campionato');
    if (champ) {
      history.replaceState(null, '', '/');
      return { name: 'championships', code: champ };
    }
    return localStorage.getItem(SESSION_KEY) ? { name: 'multiplayer' } : { name: 'home' };
  });
  const home = () => setScreen({ name: 'home' });
  useEffect(() => {
    syncPush().catch(() => undefined);
  }, []);

  return (
    <div className="app">
      {screen.name === 'home' && <Home go={setScreen} />}
      {screen.name === 'setup' && (
        <Setup onBack={home} onStart={(config) => setScreen({ name: 'game', config, key: Date.now() })} />
      )}
      {screen.name === 'game' && (
        <LocalGame
          key={screen.key}
          config={screen.config}
          onExit={home}
          onRestart={() => setScreen({ name: 'game', config: screen.config, key: Date.now() })}
        />
      )}
      {screen.name === 'multiplayer' && (
        <Multiplayer
          onExit={() =>
            screen.championship ? setScreen({ name: 'championships', code: screen.championship.code }) : home()
          }
          initialCode={screen.code}
          championship={screen.championship}
          autoJoin={screen.autoJoin}
          onAccount={(returnCode) => setScreen({ name: 'account', returnCode })}
        />
      )}
      {screen.name === 'account' && (
        <Account
          onBack={() =>
            screen.returnTo
              ? setScreen(screen.returnTo)
              : screen.returnCode === undefined
                ? home()
                : setScreen({ name: 'multiplayer', code: screen.returnCode })
          }
        />
      )}
      {screen.name === 'leaderboard' && <Leaderboard onBack={home} />}
      {screen.name === 'records' && <Records onBack={home} />}
      {screen.name === 'customize' && <Customize onBack={home} />}
      {screen.name === 'settings' && (
        <Settings
          onBack={home}
          onAccount={() => setScreen({ name: 'account', returnTo: { name: 'settings' } })}
        />
      )}
      {screen.name === 'championships' && (
        <Championships
          onBack={home}
          initialCode={screen.code}
          onPlay={(championship) => setScreen({ name: 'multiplayer', championship })}
          onAccount={() => setScreen({ name: 'account', returnTo: { name: 'championships', code: screen.code } })}
        />
      )}
    </div>
  );
}

function Home({ go }: { go: (s: Screen) => void }) {
  const account = loadAccount();
  return (
    <div className="home">
      <div className="logo">
        {[3, 2, 1, 0].map((s) => (
          <SuitIcon key={s} suit={s} size={40} />
        ))}
      </div>
      <h1>DaniloBot</h1>
      <p className="subtitle">Denari, coppe, spade, bastoni</p>
      <div className="menu">
        <button type="button" className="primary big" onClick={() => go({ name: 'setup' })}>
          Gioca contro i bot
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'multiplayer' })}>
          Multiplayer
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'leaderboard' })}>
          Classifica
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'championships' })}>
          Campionati
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'records' })}>
          Storico e statistiche
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'customize' })}>
          Personalizza
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'settings' })}>
          Impostazioni
        </button>
        <button type="button" className="big" onClick={() => go({ name: 'account' })}>
          {account ? `Account: ${account.username}` : 'Accedi o registrati'}
        </button>
      </div>
    </div>
  );
}

function Setup({ onBack, onStart }: { onBack: () => void; onStart: (c: LocalGameConfig) => void }) {
  const [cfg, setCfg] = useState<LocalGameConfig>(loadSettings);
  const start = () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
    onStart(cfg);
  };
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Nuova partita</h2>
      </header>
      <label className="field">
        <span>Il tuo nome</span>
        <input
          value={cfg.name}
          placeholder="Tu"
          maxLength={16}
          onChange={(e) => setCfg({ ...cfg, name: e.target.value })}
        />
      </label>
      <div className="field">
        <span>Giocatori</span>
        <div className="segmented">
          {[3, 4, 5, 6].map((n) => (
            <button
              key={n}
              type="button"
              className={cfg.numPlayers === n ? 'active' : ''}
              onClick={() => setCfg({ ...cfg, numPlayers: n })}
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
              className={cfg.level === l.id ? 'active' : ''}
              onClick={() => setCfg({ ...cfg, level: l.id as BotLevel })}
            >
              {l.label}
            </button>
          ))}
        </div>
        <small className="muted">{BOT_LEVELS.find((l) => l.id === cfg.level)?.description}</small>
      </div>
      <label className="field toggle">
        <input type="checkbox" checked={cfg.hints} onChange={(e) => setCfg({ ...cfg, hints: e.target.checked })} />
        <span>Suggerimenti disponibili</span>
      </label>
      <button type="button" className="primary big" onClick={start}>
        Inizia
      </button>
    </div>
  );
}
