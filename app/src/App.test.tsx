// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { timing } from './game/useLocalGame';
import { loadRecords } from './game/records';

// Node 26 definisce un proprio localStorage globale che nasconde quello di jsdom.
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

const tick = (ms = 2) => act(() => new Promise((r) => setTimeout(r, ms)));

/** Gioca come un utente: clicca dichiarazioni, carte e pulsanti finché la partita finisce. */
async function playUntilEnd(container: HTMLElement, maxSteps = 20000): Promise<number> {
  let rounds = 0;
  for (let i = 0; i < maxSteps; i++) {
    await tick();
    if (screen.queryByText('Partita finita')) return rounds;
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
    // Al massimo un giocatore è segnato di turno, e quando tocca a me sono io.
    const now = container.querySelectorAll('.seat-turn');
    expect(now.length).toBeLessThanOrEqual(1);
    if (container.querySelector('.turn-msg, .declare-bar')) {
      expect(now[0]?.classList.contains('me')).toBe(true);
    }
    const decl = container.querySelector<HTMLButtonElement>('.declare-btn:not([disabled])');
    if (decl) {
      fireEvent.click(decl);
      continue;
    }
    const card = container.querySelector<HTMLButtonElement>('.hand button.card:not([disabled])');
    if (card) fireEvent.click(card);
  }
  throw new Error('La partita non è finita');
}

describe('app: partita contro i bot', () => {
  beforeEach(() => {
    localStorage.clear();
    timing.botDelayMs = 0;
    timing.trickPauseMs = 0;
  });
  afterEach(cleanup);

  for (const players of [3, 6]) {
    it(`partita completa con ${players} giocatori, salvata nello storico`, async () => {
      const { container } = render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Gioca contro i bot' }));
      fireEvent.click(screen.getByRole('button', { name: String(players) }));
      fireEvent.click(screen.getByRole('button', { name: 'Facile' }));
      const hints = screen.getByLabelText('Suggerimenti disponibili') as HTMLInputElement;
      if (hints.checked) fireEvent.click(hints);
      fireEvent.click(screen.getByRole('button', { name: 'Inizia' }));

      const rounds = await playUntilEnd(container);
      expect(rounds).toBeGreaterThan(0);
      expect(screen.getByText(/Vince|Hai vinto/)).toBeTruthy();

      const records = loadRecords();
      expect(records).toHaveLength(1);
      expect(records[0].winner).not.toBeNull();
      expect(records[0].rounds.length).toBe(rounds + 1);

      fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
      fireEvent.click(screen.getByRole('button', { name: 'Storico e statistiche' }));
      expect(screen.getByText(/contro bot/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Statistiche' }));
      expect(screen.getByText('Partite finite').parentElement!.textContent).toContain('1');
    }, 120_000);
  }
});
