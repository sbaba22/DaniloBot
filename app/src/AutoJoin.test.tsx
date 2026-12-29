// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Multiplayer } from './screens/Multiplayer';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

/** Finto server: annota chi si collega e risponde ai rientri come una stanza sparita. */
const sent: { room: string; msg: { t: string; name?: string; session?: string } }[] = [];
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  onopen?: () => void;
  onclose?: (() => void) | null;
  onmessage?: (e: { data: string }) => void;
  constructor(private url: string) {
    setTimeout(() => this.readyState === 1 && this.onopen?.(), 0);
  }
  send(data: string) {
    const msg = JSON.parse(data);
    sent.push({ room: this.url.slice(-4), msg });
    if (msg.t === 'rejoin') {
      const error = { t: 'error', message: 'Impossibile rientrare nella stanza' };
      setTimeout(() => this.onmessage?.({ data: JSON.stringify(error) }), 0);
    }
  }
  close() {
    this.readyState = 3;
  }
}

const show = () =>
  render(
    <StrictMode>
      <Multiplayer onExit={() => {}} onAccount={() => {}} initialCode="ABCD" autoJoin />
    </StrictMode>,
  );
// Più attese brevi: React ridisegna solo alla fine di ogni act.
const wait = async () => {
  for (let i = 0; i < 10; i++) await act(() => vi.advanceTimersByTimeAsync(20));
};

beforeEach(() => {
  store.clear();
  sent.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('da una notifica si entra subito nella stanza, una volta sola', async () => {
  store.set('danilobot.account.v1', JSON.stringify({ username: 'anna', session: 's' }));
  show();
  await wait();
  expect(sent).toEqual([{ room: 'ABCD', msg: { t: 'join', name: 'anna', session: 's', back: 'classico' } }]);
});

it('se la vecchia stanza non esiste più, si entra in quella nuova', async () => {
  store.set('danilobot.account.v1', JSON.stringify({ username: 'anna', session: 's' }));
  store.set('danilobot.session.v1', JSON.stringify({ code: 'VECC', token: 't' }));
  show();
  await wait();
  expect(sent.map((s) => `${s.room} ${s.msg.t}`)).toEqual(['VECC rejoin', 'ABCD join']);
});

it("senza accesso resta la schermata con il codice già scritto", async () => {
  show();
  await wait();
  expect(sent).toEqual([]);
  expect((screen.getByPlaceholderText('CODICE') as HTMLInputElement).value).toBe('ABCD');
});

it('telefono bloccato in sala d’attesa: si riprende un posto da soli, ma non dopo ore', async () => {
  const lobby = (at: number) => JSON.stringify({ code: 'ABCD', token: 't', lobby: { name: 'Anna', at } });
  const open = () => render(<Multiplayer onExit={() => {}} onAccount={() => {}} />);
  store.set('danilobot.session.v1', lobby(Date.now() - 60_000));
  open();
  await wait();
  expect(sent.map((s) => `${s.room} ${s.msg.t} ${s.msg.name ?? ''}`)).toEqual(['ABCD rejoin ', 'ABCD join Anna']);
  cleanup();
  sent.length = 0;
  store.set('danilobot.session.v1', lobby(Date.now() - 3 * 60 * 60_000));
  open();
  await wait();
  expect(sent.map((s) => s.msg.t)).toEqual(['rejoin']);
  expect(screen.getByText(/Impossibile rientrare/)).toBeTruthy();
});
