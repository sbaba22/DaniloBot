import { useEffect, useState } from 'react';
import { PushState, disablePush, enablePush, pushState } from '../game/push';

/**
 * Attiva o disattiva le notifiche delle partite di campionato su questo dispositivo.
 * Con `prompt` compare solo a chi può ancora attivarle.
 */
export function Notifications({ prompt = false }: { prompt?: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    pushState().then(setState, () => setState('unsupported'));
  }, []);

  const run = async (action: () => Promise<PushState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!state || (prompt && state !== 'off' && state !== 'ios')) return null;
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
      {state === 'off' && (
        <button type="button" className="primary" disabled={busy} onClick={() => void run(enablePush)}>
          Attiva le notifiche
        </button>
      )}
      {state === 'on' && (
        <button type="button" disabled={busy} onClick={() => void run(disablePush)}>
          Disattiva
        </button>
      )}
    </div>
  );
}
