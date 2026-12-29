// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type GameRecord, type Observation, newGame, newRecord, mulberry32, observe } from '@danilobot/engine';
import { Chat } from './components/Chat';
import { RoundSummary } from './components/RoundSummary';
import { getBack } from './game/appearance';
import { deleteRecord, saveRecord } from './game/records';
import { Customize } from './screens/Customize';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});
beforeEach(() => store.clear());
afterEach(cleanup);

/** Classificata con 10 dichiarazioni esatte di fila. */
const won = (): GameRecord => ({
  ...newRecord('multiplayer', ['Anna', 'Bruno'].map((name) => ({ name, kind: 'human' as const, account: name }))),
  tags: ['classificata'],
  rounds: Array.from({ length: 10 }, (_, i) => ({
    roundIndex: i,
    cardsPerPlayer: 3,
    dealer: 0,
    hands: [],
    declarations: [1, 1],
    tricksWon: [1, 1],
    livesLost: [0, i === 9 ? 3 : 0],
  })),
  winner: 0,
});
const radio = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLButtonElement;

it('i dorsi si sbloccano giocando e restano anche senza storico', () => {
  store.set('danilobot.account.v1', JSON.stringify({ username: 'Anna', session: 's' }));
  const { unmount } = render(<Customize onBack={() => undefined} />);
  expect(radio(/Fulmine/).disabled).toBe(true);
  expect(radio(/Arlecchino/).textContent).toContain('(0/5)');
  unmount();

  const r = won();
  saveRecord(r);
  const obs: Observation = { ...observe(newGame(3, mulberry32(1)), 0), phase: 'gameOver', winner: 0 };
  const summary = <RoundSummary obs={obs} names={['Io', 'A', 'B']}>x</RoundSummary>;
  const first = render(summary);
  expect(screen.getByText(/Dorso Fulmine/)).toBeTruthy();
  first.unmount();
  const second = render(summary);
  expect(screen.queryByText(/Hai sbloccato/)).toBeNull(); // annunciato una volta sola
  second.unmount();

  deleteRecord(r.id);
  render(<Customize onBack={() => undefined} />);
  fireEvent.click(radio(/Fulmine/));
  expect(getBack()).toBe('fulmine');
  fireEvent.click(radio(/Bordeaux/));
  expect(document.documentElement.dataset.felt).toBe('bordeaux');
});

it('le frasi rapide scelte compaiono nella chat', () => {
  const { unmount } = render(<Customize onBack={() => undefined} />);
  fireEvent.change(screen.getByLabelText('Frase 1'), { target: { value: 'Daje!' } });
  fireEvent.click(screen.getByLabelText('Togli la frase 2'));
  unmount();
  render(<Chat messages={[]} onSend={() => true} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  expect(screen.getByRole('button', { name: 'Daje!' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Muoviti 😴' })).toBeNull();
});
