// @vitest-environment jsdom
/**
 * Test di account e partite classificate dall'interfaccia, contro un server
 * di prova acceso (crea account veri):
 *   MP_URL=http://127.0.0.1:3000 npx vitest run src/Ranked.test.tsx
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { ServerMessage, legalMovesObs } from '@danilobot/engine';
import App from './App';

const MP_URL = process.env.MP_URL;

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

const tick = (ms = 5) => act(() => new Promise((r) => setTimeout(r, ms)));
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

async function until<T>(get: () => T | null | undefined | false): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const v = get();
    if (v) return v;
    await tick(10);
  }
  throw new Error('Mai comparso: ' + document.body.textContent);
}

describe.skipIf(!MP_URL)('app: partita classificata contro server reale', () => {
  afterEach(cleanup);

  it('registrazione, stanza classificata, Elo, classifica e profilo', async () => {
    const origin = new URL(MP_URL!).origin;
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      realFetch(typeof input === 'string' && input.startsWith('/') ? origin + input : input, init)) as typeof fetch;
    Object.defineProperty(window, 'location', { configurable: true, value: new URL(origin + '/') });
    globalThis.WebSocket = WebSocket as unknown as typeof globalThis.WebSocket;
    const id = Math.random().toString(36).slice(2, 8);

    const { container } = render(<App />);
    fireEvent.click(button('Multiplayer')!);
    expect((screen.getByLabelText(/Partita classificata/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(button('Accedi o registrati')!);
    fireEvent.click(button('Sono nuovo')!);
    fireEvent.change(screen.getByLabelText('Nome utente'), { target: { value: `ui_${id}` } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'corta' } });
    fireEvent.click(button('Registrati')!);
    await until(() => screen.queryByText(/da 8 a 128/));
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password1' } });
    fireEvent.click(button('Registrati')!);

    // Dopo l'accesso si torna al multiplayer.
    const ranked = await until(() => screen.queryByLabelText(/Partita classificata/));
    fireEvent.click(ranked);
    expect(screen.queryByText('Livello dei bot')).toBeNull();
    fireEvent.click(button('Crea stanza')!);
    const waiting = await until(() => button('Mancano 2 giocatori') as HTMLButtonElement | null);
    expect(waiting.disabled).toBe(true);
    const code = container.querySelector('.room-code strong')!.textContent!;

    const sockets: WebSocket[] = [];
    for (const n of ['b', 'c']) {
      const res = await realFetch(`${origin}/api/register`, {
        method: 'POST',
        body: JSON.stringify({ username: `${n}_${id}`, password: 'password1' }),
      });
      const { session } = (await res.json()) as { session: string };
      const ws = new WebSocket(`${origin.replace('http', 'ws')}/ws?room=${code}`);
      sockets.push(ws);
      ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name: '', session })));
      ws.on('message', (d) => {
        const m = JSON.parse(String(d)) as ServerMessage;
        if (m.t !== 'game') return;
        // Quando il giocatore dell'interfaccia esce, il ruolo di host passa a uno di loro.
        if (m.obs.phase === 'roundOver' && m.host === m.obs.me) ws.send(JSON.stringify({ t: 'nextRound' }));
        if (m.obs.toMove !== m.obs.me) return;
        if (m.obs.phase !== 'declare' && m.obs.phase !== 'play') return;
        const legal = legalMovesObs(m.obs);
        ws.send(JSON.stringify({ t: 'move', move: legal[Math.floor(Math.random() * legal.length)] }));
      });
    }
    fireEvent.click(await until(() => button('Inizia in 3')));
    await until(() => screen.queryByText(/⏱/));
    expect(button(/Suggerimento/)).toBeNull();

    // Si esce a metà partita e si rientra: il codice è già compilato.
    window.confirm = () => true;
    fireEvent.click(button('✕ Esci')!);
    fireEvent.click(button('Multiplayer')!);
    expect((screen.getByPlaceholderText('CODICE') as HTMLInputElement).value).toBe(code);
    fireEvent.click(button('Entra')!);
    await until(() => container.querySelector('.table') ?? container.querySelector('.elo-changes'));

    for (let i = 0; i < 5000 && !container.querySelector('.elo-changes'); i++) {
      const target =
        button(/^Prossimo round/) ??
        button('Alto') ??
        container.querySelector('.declare-btn:not([disabled])') ??
        container.querySelector('.hand button.card:not([disabled])');
      if (target) fireEvent.click(target);
      await tick();
    }
    expect(container.querySelectorAll('.elo-changes li')).toHaveLength(3);
    fireEvent.click(await until(() => button('Menu')));
    sockets.forEach((ws) => ws.close());

    fireEvent.click(button('Classifica')!);
    await until(() => container.querySelector('.leaderboard .mine'));
    fireEvent.click(button(/Indietro/)!);
    fireEvent.click(button(`Account: ui_${id}`)!);
    await until(() => screen.queryByText(/Partite classificate: 1/));
    fireEvent.click(button("Esci dall'account")!);
    fireEvent.click(button(/Indietro/)!);
    expect(button('Accedi o registrati')).not.toBeNull();
    globalThis.fetch = realFetch;
  }, 90_000);
});
