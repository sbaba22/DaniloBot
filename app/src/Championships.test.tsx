// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChampionshipView } from '@danilobot/engine';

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

const champ: ChampionshipView = {
  code: 'ABC234',
  name: 'Natale',
  owner: 'anna',
  createdAt: '2026-12-01T00:00:00Z',
  members: [
    { id: 'm1', name: 'anna', account: 'anna' },
    { id: 'm2', name: 'Zio Pino' },
    { id: 'm3', name: 'Nonna' },
  ],
  games: [],
  standings: [],
};

const champAction = vi.fn(async () => champ);
vi.mock('./game/championships', () => ({
  fetchMyChampionships: vi.fn(async () => []),
  createChampionship: vi.fn(),
  fetchChampionship: vi.fn(async () => champ),
  champAction,
  today: () => '2026-12-24',
}));

const { Championships } = await import('./screens/Championships');

describe('campionati: inserimento di una partita', () => {
  beforeEach(() => {
    store.clear();
    store.set('danilobot.account.v1', JSON.stringify({ username: 'anna', session: 's' }));
  });
  afterEach(cleanup);

  it('si scelgono i giocatori e i piazzamenti, anche a pari merito', async () => {
    render(<Championships onBack={() => {}} onAccount={() => {}} initialCode="abc234" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Partite' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Aggiungi partita' }));
    for (const n of ['Zio Pino', 'anna', 'Nonna']) fireEvent.click(screen.getByRole('button', { name: n }));
    fireEvent.change(screen.getByLabelText('Piazzamento di Nonna'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salva la partita' }));
    await waitFor(() => expect(champAction).toHaveBeenCalled());
    expect(champAction).toHaveBeenCalledWith('ABC234', {
      action: 'addGame',
      playedAt: '2026-12-24',
      places: [
        { member: 'm2', place: 1 },
        { member: 'm1', place: 2 },
        { member: 'm3', place: 2 },
      ],
      note: '',
    });
  });

  it('senza account chiede di accedere', () => {
    store.clear();
    render(<Championships onBack={() => {}} onAccount={() => {}} />);
    expect(screen.getByRole('button', { name: 'Accedi o registrati' })).toBeTruthy();
  });
});
