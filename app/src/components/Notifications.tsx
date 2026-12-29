import { useEffect, useState } from 'react';
import { loadAccount } from '../game/account';
import { PushState, disablePush, enablePush, pushState, testPush } from '../game/push';

/** Attiva, prova o disattiva le notifiche delle partite di campionato su questo dispositivo. */
export function Notifications({ onAccount }: { onAccount: () => void }) {
  const loggedIn = loadAccount() !== null;
  const [tested, setTested] = useState(false);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    pushState().then(setState, () => setState('unsupported'));
  }, []);

  const run = async (action: () => Promise<PushState>) => {
    setBusy(true);
    setError(null);
    setTested(false);
    try {
      setState(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  return (
    <div className="panel">
      <h3>🔔 Notifiche</h3>
      <small className="muted">
        {state === 'on' && 'Attive: questo dispositivo ti avvisa quando qualcuno apre una partita nei tuoi campionati.'}
        {state === 'off' && 'Ricevi un avviso quando qualcuno apre una partita nei tuoi campionati: un tocco e sei nella stanza.'}
        {state === 'denied' && 'Sono bloccate: riattivale dalle impostazioni del telefono, alla voce di questa app o del browser.'}
        {state === 'ios' && "Su iPhone serve l'app sulla schermata Home: in Safari tocca Condividi, poi \"Aggiungi alla schermata Home\", e attivale da lì."}
        {state === 'unsupported' && 'Questo browser non le permette.'}
      </small>
      {error && <p className="form-error">{error}</p>}
      {state === 'off' && !loggedIn && (
        <button type="button" onClick={onAccount}>
          Accedi o registrati per attivarle
        </button>
      )}
      {state === 'off' && loggedIn && (
        <button type="button" className="primary" disabled={busy} onClick={() => void run(enablePush)}>
          Attiva le notifiche
        </button>
      )}
      {tested && <p>Inviata: dovrebbe comparire entro pochi secondi.</p>}
      {state === 'on' && (
        <div className="row">
          <button
            type="button"
            className="grow"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await testPush();
                setTested(true);
                return 'on';
              })
            }
          >
            Invia una prova
          </button>
          <button type="button" className="grow" disabled={busy} onClick={() => void run(disablePush)}>
            Disattiva
          </button>
        </div>
      )}
    </div>
  );
}
