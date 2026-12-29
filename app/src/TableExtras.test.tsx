// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type ChatMessage, type GameState, mulberry32, newGame, observe, revealHands } from '@danilobot/engine';
import { Table } from './components/Table';
import { BUBBLE_MS, useBubbles } from './game/useBubbles';
import { setVibration } from './game/vibration';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

const NAMES = ['Io', 'Anna', 'Bruno', 'Carla'];
const base = {
  names: NAMES,
  shownTrick: null,
  onMove: () => undefined,
  hint: { allowed: false, loading: false, stats: null },
  onRequestHint: () => undefined,
};
const vibrate = vi.fn();

beforeEach(() => {
  store.clear();
  vibrate.mockClear();
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('le carte coperte hanno il dorso scelto dal loro giocatore, non il mio', () => {
  store.set('danilobot.back.v1', 'verde');
  const obs = observe(newGame(4, mulberry32(1), { dealer: 3 }), 0);
  const { container } = render(<Table {...base} obs={obs} myTurn={false} backs={['verde', 'fulmine', null, 'blu']} />);
  const backs = [...container.querySelectorAll('.seat')].map((s) => s.querySelector('.card-back')!.className);
  expect(backs.map((c) => /back-(?!back)(\w+)$/.exec(c)?.[1])).toEqual(['fulmine', 'classico', 'blu']);
});

it('vibra una volta quando arriva il mio turno, se non è disattivata', () => {
  const obs = observe(newGame(4, mulberry32(1), { dealer: 3 }), 0);
  const { rerender } = render(<Table {...base} obs={obs} myTurn={false} />);
  expect(vibrate).not.toHaveBeenCalled();
  rerender(<Table {...base} obs={obs} myTurn />);
  rerender(<Table {...base} obs={{ ...obs }} myTurn />);
  expect(vibrate).toHaveBeenCalledTimes(1);
  setVibration(false);
  rerender(<Table {...base} obs={obs} myTurn={false} />);
  rerender(<Table {...base} obs={obs} myTurn />);
  expect(vibrate).toHaveBeenCalledTimes(1);
});

it('a presa finita le carte volano verso il posto di chi ha vinto', () => {
  const obs = observe(newGame(4, mulberry32(1), { dealer: 3 }), 0);
  const trick = [10, 39, 5, 6].map((card, player) => ({ player, card, aceHigh: false }));
  const { container, rerender } = render(<Table {...base} obs={{ ...obs, trick }} myTurn={false} />);
  expect(container.querySelector('.trick-collect')).toBeNull();
  for (const winner of [1, 2, 0]) {
    const shown = trick.map((t) => ({ ...t, player: (t.player + winner + 3) % 4 }));
    rerender(<Table {...base} obs={obs} shownTrick={shown} myTurn={false} />);
    const to = container.querySelector<HTMLElement>('.trick-collect')!.style.getPropertyValue('--to-x');
    expect(container.querySelector('.seat-winner')!.textContent).toContain(NAMES[winner]);
    expect(to.startsWith(winner === 1 ? 'calc(0%' : winner === 2 ? 'calc(50%' : '50%')).toBe(true);
  }
});

it('i messaggi nuovi sono fumetti vicino a chi li manda, poi spariscono', () => {
  const obs = observe(newGame(4, mulberry32(1), { dealer: 3 }), 0);
  const msg = (id: number, seat: number | undefined, text: string): ChatMessage => ({ id, name: 'x', text, mine: seat === 0, seat });
  function Show({ messages }: { messages: ChatMessage[] | null }) {
    return <Table {...base} obs={obs} myTurn={false} bubbles={useBubbles(messages)} />;
  }
  const { container, rerender } = render(<Show messages={null} />);
  const old = [msg(1, 1, 'vecchio')];
  rerender(<Show messages={old} />);
  expect(container.querySelector('.bubble')).toBeNull();
  rerender(<Show messages={[...old, msg(2, 2, 'Bella!'), msg(3, 0, 'Ahia'), msg(4, undefined, 'uscito')]} />);
  expect(container.querySelectorAll('.bubble')).toHaveLength(2);
  expect(screen.getByText('Bella!').closest('.seat')!.textContent).toContain('Bruno');
  expect(screen.getByText('Ahia').closest('.me')).toBeTruthy();
  act(() => void vi.advanceTimersByTime(BUBBLE_MS + 10));
  expect(container.querySelector('.bubble')).toBeNull();
});

it('da eliminato si chiede la mano a chi gioca e la si vede quando accetta', () => {
  const state: GameState = newGame(4, mulberry32(1), { dealer: 3 });
  state.alive = [false, true, false, true];
  state.hands[0] = [];
  state.hands[2] = [];
  state.toMove = 1;
  const onAsk = vi.fn();
  const show = (asked: number[], shown: number[]) => (
    <Table {...base} obs={revealHands(observe(state, 0), state, shown)} myTurn={false} spectate={{ asked, shown, onAsk }} />
  );
  const { container, rerender } = render(show([], []));
  expect(screen.queryByRole('button', { name: 'Bruno' })).toBeNull(); // eliminato anche lui
  fireEvent.click(screen.getByRole('button', { name: 'Carla' }));
  expect(onAsk).toHaveBeenCalledWith(3);
  rerender(show([3], []));
  expect((screen.getByRole('button', { name: /in attesa/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(container.querySelectorAll('.spectator .card')).toHaveLength(0);
  rerender(show([], [3]));
  expect(screen.getByText('Carte di Carla')).toBeTruthy();
  expect(container.querySelectorAll('.spectator .card')).toHaveLength(6);
});
