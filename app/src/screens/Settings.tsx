import { useState } from 'react';
import { Notifications } from '../components/Notifications';
import { setVibration, vibrationOn, vibrationSupported } from '../game/vibration';

export function Settings({ onBack, onAccount }: { onBack: () => void; onAccount: () => void }) {
  const [vibration, setVibrationState] = useState(vibrationOn);
  const canVibrate = vibrationSupported();
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Impostazioni</h2>
      </header>
      <Notifications onAccount={onAccount} />
      <section className="panel">
        <h3>📳 Vibrazione</h3>
        <label className="field toggle">
          <input
            type="checkbox"
            checked={canVibrate && vibration}
            disabled={!canVibrate}
            onChange={(e) => {
              setVibration(e.target.checked);
              setVibrationState(e.target.checked);
            }}
          />
          <span>Vibra quando tocca a te</span>
        </label>
        {!canVibrate && (
          <small className="muted">Questo dispositivo non lo permette (gli iPhone non fanno vibrare le app web).</small>
        )}
      </section>
    </div>
  );
}
