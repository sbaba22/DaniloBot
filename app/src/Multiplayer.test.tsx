// @vitest-environment jsdom
/**
 * Test dell'interfaccia multiplayer contro un server acceso:
 *   MP_URL=http://127.0.0.1:3000 npx vitest run src/Multiplayer.test.tsx
 * (avviare il server con BOT_DELAY_MS=0 TRICK_PAUSE_MS=0 per farlo in fretta).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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

describe.skipIf(!MP_URL)('app: multiplayer contro server reale', () => {
  afterEach(cleanup);

  it('crea una stanza, la avvia con i bot e gioca fino alla fine', async () => {
    const origin = new URL(MP_URL!);
    // L'app usa indirizzi relativi e location.host: puntiamoli al server di prova.
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      realFetch(typeof input === 'string' && input.startsWith('/') ? origin.origin + input : input, init)) as typeof fetch;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL(origin.origin + '/'),
    });
    globalThis.WebSocket = (await import('ws')).default as unknown as typeof WebSocket;

    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Multiplayer' }));
    fireEvent.change(screen.getByPlaceholderText('Nome'), { target: { value: 'Tester' } });
    fireEvent.click(screen.getByRole('button', { name: 'Facile' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crea stanza' }));

    let started = false;
    let rounds = 0;
    for (let i = 0; i < 30000; i++) {
      await tick();
      if (screen.queryByText('Partita finita')) break;
      const start = screen.queryByRole('button', { name: /^Inizia/ });
      if (start) {
        expect(screen.getByText(/Condividi link/)).toBeTruthy();
        fireEvent.click(start);
        started = true;
        continue;
      }
      const next = screen.queryByRole('button', { name: 'Prossimo round' });
      if (next) {
        rounds++;
        fireEvent.click(next);
        continue;
      }
      const alto = screen.queryByRole('button', { name: 'Alto' });
      if (alto) {
        fireEvent.click(alto);
        continue;
      }
      const decl = container.querySelector<HTMLButtonElement>('.declare-btn:not([disabled])');
      if (decl) {
        fireEvent.click(decl);
        continue;
      }
      const card = container.querySelector<HTMLButtonElement>('.hand button.card:not([disabled])');
      if (card) fireEvent.click(card);
    }
    expect(started).toBe(true);
    expect(screen.getByText('Partita finita')).toBeTruthy();
    expect(rounds).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    globalThis.fetch = realFetch;
  }, 240_000);
});
