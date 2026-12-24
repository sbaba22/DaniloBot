// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@danilobot/engine';
import { Chat } from './components/Chat';
import { QUICK_PHRASES } from './game/quickPhrases';

const msg = (id: number, text: string, mine = false): ChatMessage => ({ id, name: mine ? 'Io' : 'Bruno', text, mine });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('non letti e anteprima solo per i messaggi nuovi degli altri', () => {
  const show = (messages: ChatMessage[]) => <Chat messages={messages} onSend={() => true} />;
  const old = [msg(1, 'vecchio')];
  const { rerender } = render(show(old));
  expect(screen.getByRole('button', { name: 'Chat' })).toBeTruthy();
  rerender(show([...old, msg(2, 'mio', true)]));
  expect(screen.queryByText('mio')).toBeNull();
  const all = [...old, msg(2, 'mio', true), msg(3, 'nuovo')];
  rerender(show(all));
  expect(screen.getByText('nuovo')).toBeTruthy();
  act(() => void vi.advanceTimersByTime(4100));
  expect(screen.queryByText('nuovo')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Chat, 1 da leggere' }));
  expect(screen.getByText('vecchio')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
  expect(screen.getByRole('button', { name: 'Chat' })).toBeTruthy();
});

it('una frase rapida si manda e chiude; il testo resta se non parte', () => {
  let online = false;
  const onSend = vi.fn(() => online);
  render(<Chat messages={[]} onSend={onSend} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chat' }));
  const input = screen.getByLabelText('Messaggio') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'ciao' } });
  fireEvent.click(screen.getByRole('button', { name: 'Invia' }));
  expect(input.value).toBe('ciao');
  online = true;
  fireEvent.click(screen.getByRole('button', { name: 'Invia' }));
  expect(input.value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: QUICK_PHRASES[0] }));
  expect(onSend).toHaveBeenLastCalledWith(QUICK_PHRASES[0]);
  expect(screen.queryByRole('dialog')).toBeNull();
});
