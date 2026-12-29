// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChampionshipView, GameRecord } from '@danilobot/engine';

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
    { id: 'm2', name: 'Pino', account: 'Pino' },
    { id: 'm3', name: 'Nonna', account: 'Nonna' },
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
  localDate: (iso: string) => iso.slice(0, 10),
}));

const appGame: GameRecord = {
  id: 'rec-1',
  version: 1,
  mode: 'multiplayer',
  startedAt: '2026-12-20T20:00:00Z',
  endedAt: '2026-12-20T20:30:00Z',
  players: [
    { name: 'Anna', kind: 'human', account: 'anna' },
    { name: 'Bot 1', kind: 'bot' },
    { name: 'Bruno', kind: 'human', account: 'Bruno' },
  ],
  rounds: [
    { roundIndex: 0, cardsPerPlayer: 6, dealer: 0, hands: [], declarations: [], tricksWon: [], livesLost: [0, 3, 1] },
    { roundIndex: 1, cardsPerPlayer: 5, dealer: 1, hands: [], declarations: [], tricksWon: [], livesLost: [3, 0, 0] },
  ],
  winner: 2,
  tags: [],
};
vi.mock('./game/account', async (orig) => ({
  ...(await orig<typeof import('./game/account')>()),
  fetchMyRecords: vi.fn(async () => [appGame]),
}));

const { Championships } = await import('./screens/Championships');

describe('campionati: inserimento di una partita', () => {
  beforeEach(() => {
    store.clear();
    store.set('danilobot.account.v1', JSON.stringify({ username: 'anna', session: 's' }));
  });
  afterEach(cleanup);

  it('si scelgono i giocatori e i piazzamenti, anche a pari merito', async () => {
    render(<Championships onBack={() => {}} onAccount={() => {}} onPlay={() => {}} initialCode="abc234" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Partite' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Partita dal vivo' }));
    for (const n of ['Pino', 'anna', 'Nonna']) fireEvent.click(screen.getByRole('button', { name: n }));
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

  it('concluso: si vede chi ha vinto e non si possono aggiungere partite', async () => {
    champ.closed = { at: '2026-12-29T10:00:00Z', wonBy: ['anna'] };
    try {
      render(<Championships onBack={() => {}} onAccount={() => {}} onPlay={() => {}} initialCode="ABC234" />);
      expect(await screen.findByText(/Vince anna/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Gioca una partita' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Partite' }));
      expect(screen.queryByRole('button', { name: '+ Partita dal vivo' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Impostazioni' }));
      expect(screen.getByRole('button', { name: 'Riapri il campionato' })).toBeTruthy();
    } finally {
      delete champ.closed;
    }
  });

  it("si sceglie una partita giocata nell'app: contano solo gli account", async () => {
    champAction.mockClear();
    render(<Championships onBack={() => {}} onAccount={() => {}} onPlay={() => {}} initialCode="ABC234" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Partite' }));
    fireEvent.click(screen.getByRole('button', { name: "+ Partita giocata nell'app" }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aggiungi al campionato' }));
    await waitFor(() => expect(champAction).toHaveBeenCalled());
    expect(champAction).toHaveBeenCalledWith('ABC234', {
      action: 'addAppGame',
      recordId: 'rec-1',
      playedAt: '2026-12-20',
      placings: [
        { account: 'Bruno', place: 1 },
        { account: 'anna', place: 2 },
      ],
    });
  });

  it('si crea una partita direttamente dal campionato', async () => {
    const onPlay = vi.fn();
    render(<Championships onBack={() => {}} onAccount={() => {}} onPlay={onPlay} initialCode="ABC234" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gioca una partita' }));
    expect(onPlay).toHaveBeenCalledWith({ code: 'ABC234', name: 'Natale' });
  });

  it('senza account chiede di accedere', () => {
    store.clear();
    render(<Championships onBack={() => {}} onAccount={() => {}} onPlay={() => {}} />);
    expect(screen.getByRole('button', { name: 'Accedi o registrati' })).toBeTruthy();
  });
});
