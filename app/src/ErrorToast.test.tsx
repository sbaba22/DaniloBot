// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('i messaggi di errore spariscono da soli, e uno nuovo riparte da capo', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
  render(<Multiplayer onExit={() => {}} onAccount={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('Nome'), { target: { value: 'Anna' } });
  const fail = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Crea stanza' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
  };
  const shown = () => screen.queryByText(/Server non raggiungibile/) !== null;
  await fail();
  expect(shown()).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  await fail();
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(shown()).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(1100));
  expect(shown()).toBe(false);
});
