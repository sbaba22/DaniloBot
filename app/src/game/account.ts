/** Account del giocatore: sessione salvata sul dispositivo e chiamate al server. */

import type { GameRecord, PublicAccount } from '@danilobot/engine';

const KEY = 'danilobot.account.v1';

export interface SavedAccount {
  username: string;
  session: string;
}

export function loadAccount(): SavedAccount | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedAccount | null;
  } catch {
    return null;
  }
}

function saveAccount(account: SavedAccount): void {
  localStorage.setItem(KEY, JSON.stringify(account));
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, body?: object): Promise<T> {
  const session = loadAccount()?.session;
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: session ? { authorization: `Bearer ${session}` } : {},
      body: body && JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    throw new ApiError('Server non raggiungibile: controlla la connessione', 0);
  }
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? 'Errore del server', res.status);
  return data as T;
}

export async function enter(action: 'login' | 'register', username: string, password: string): Promise<PublicAccount> {
  const { session, account } = await api<{ session: string; account: PublicAccount }>(`/api/${action}`, {
    username,
    password,
  });
  saveAccount({ username: account.username, session });
  return account;
}

/** Dati aggiornati; se la sessione non vale più, il dispositivo la dimentica. */
export async function fetchMe(): Promise<PublicAccount> {
  try {
    return await api<PublicAccount>('/api/me');
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) localStorage.removeItem(KEY);
    throw e;
  }
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  const { session } = await api<{ session: string }>('/api/password', { oldPassword, newPassword });
  saveAccount({ ...loadAccount()!, session });
}

export function logout(): void {
  void api('/api/logout', {}).catch(() => undefined);
  localStorage.removeItem(KEY);
}

export const fetchLeaderboard = () => api<PublicAccount[]>('/api/leaderboard');

/** Partite online a cui ha partecipato l'account (serve l'accesso). */
export const fetchMyRecords = () => api<GameRecord[]>('/api/records');
