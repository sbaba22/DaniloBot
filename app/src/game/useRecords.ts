import { useEffect, useState } from 'react';
import type { GameRecord } from '@danilobot/engine';
import { fetchMyRecords, loadAccount } from './account';
import { loadRecords } from './records';

/** Partite di questo dispositivo più, con l'accesso fatto, quelle online dell'account; dalla più recente. */
export function useRecords() {
  const [account] = useState(loadAccount);
  const [local, setLocal] = useState<GameRecord[]>(loadRecords);
  const [online, setOnline] = useState<{ status: 'off' | 'loading' | 'ok' | 'error'; list: GameRecord[] }>({
    status: account ? 'loading' : 'off',
    list: [],
  });

  useEffect(() => {
    if (!account) return;
    fetchMyRecords().then(
      (list) => setOnline({ status: 'ok', list }),
      () => setOnline({ status: 'error', list: [] }),
    );
  }, [account]);

  const localIds = new Set(local.map((r) => r.id));
  const all = [...local, ...online.list.filter((r) => !localIds.has(r.id))].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt),
  );
  return { account, all, localIds, status: online.status, reload: () => setLocal(loadRecords()) };
}
