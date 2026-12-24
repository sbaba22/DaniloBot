import { FormEvent, useEffect, useState } from 'react';
import type { PublicAccount } from '@danilobot/engine';
import { disablePush } from '../game/push';
import { changePassword, enter, fetchMe, loadAccount, logout } from '../game/account';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Account({ onBack }: { onBack: () => void }) {
  const [logged, setLogged] = useState(() => loadAccount() !== null);
  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Account</h2>
      </header>
      {logged ? <Profile onLogout={() => setLogged(false)} /> : <Login onDone={onBack} />}
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [action, setAction] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await enter(action, username, password);
      onDone();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <form className="panel" onSubmit={submit}>
      <div className="segmented">
        <button type="button" className={action === 'login' ? 'active' : ''} onClick={() => setAction('login')}>
          Ho un account
        </button>
        <button type="button" className={action === 'register' ? 'active' : ''} onClick={() => setAction('register')}>
          Sono nuovo
        </button>
      </div>
      <label className="field">
        <span>Nome utente</span>
        <input
          value={username}
          maxLength={16}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          onChange={(e) => setUsername(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Password</span>
        <input
          type="password"
          value={password}
          maxLength={128}
          autoComplete={action === 'login' ? 'current-password' : 'new-password'}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {action === 'register' && (
        <small className="muted">
          Almeno 8 caratteri. Se la dimentichi, può reimpostarla solo chi gestisce il server.
        </small>
      )}
      {error && <p className="form-error">{error}</p>}
      <button type="submit" className="primary big" disabled={busy || !username.trim() || !password}>
        {action === 'login' ? 'Accedi' : 'Registrati'}
      </button>
    </form>
  );
}

function Profile({ onLogout }: { onLogout: () => void }) {
  const [me, setMe] = useState<PublicAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchMe()
      .then(setMe)
      .catch((e) => {
        setError(message(e));
        if (!loadAccount()) onLogout();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await changePassword(oldPassword, newPassword);
      setOldPassword('');
      setNewPassword('');
      setPasswordMsg('Password cambiata. Gli altri dispositivi dovranno accedere di nuovo.');
    } catch (err) {
      setPasswordMsg(message(err));
    }
  };

  return (
    <>
      <section className="panel">
        <h3>{loadAccount()?.username}</h3>
        {error && <p className="form-error">{error}</p>}
        {me && (
          <>
            <span className="big-elo">{me.elo}</span>
            <span className="muted">
              {me.games === 0
                ? 'Nessuna partita classificata ancora'
                : `Partite classificate: ${me.games} · vittorie: ${me.wins}`}
            </span>
          </>
        )}
      </section>
      <form className="panel" onSubmit={submit}>
        <h3>Cambia password</h3>
        <label className="field">
          <span>Password attuale</span>
          <input
            type="password"
            autoComplete="current-password"
            value={oldPassword}
            onChange={(e) => setOldPassword(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Nuova password (almeno 8 caratteri)</span>
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </label>
        {passwordMsg && <p>{passwordMsg}</p>}
        <button type="submit" disabled={!oldPassword || !newPassword}>
          Cambia
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          // Le notifiche sono dell'account: chi esce non le riceve più su questo dispositivo.
          void disablePush().catch(() => undefined);
          logout();
          onLogout();
        }}
      >
        Esci dall'account
      </button>
    </>
  );
}
