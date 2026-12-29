// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { fromB64url } from '@danilobot/engine';
import { disablePush, enablePush, pushState, syncPush, testPush } from './game/push';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

let serverKey = 'AAAA';
let current: ReturnType<typeof makeSub> | null = null;
let count = 0;
const posts: Record<string, unknown>[] = [];

function makeSub(key: string) {
  const endpoint = `https://fcm.googleapis.com/${++count}`;
  return {
    endpoint,
    options: { applicationServerKey: fromB64url(key).buffer },
    toJSON: () => ({ endpoint }),
    unsubscribe: async () => {
      current = null;
      return true;
    },
  };
}

const reg = {
  pushManager: {
    getSubscription: async () => current,
    subscribe: async ({ applicationServerKey }: { applicationServerKey: string }) => (current = makeSub(applicationServerKey)),
  },
};

beforeEach(() => {
  store.clear();
  store.set('danilobot.account.v1', JSON.stringify({ username: 'Anna', session: 's' }));
  current = null;
  serverKey = 'AAAA';
  posts.length = 0;
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(reg), getRegistration: async () => reg },
  });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    if (init.body) posts.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(init.body ? {} : { key: serverKey }));
  });
});

it('attiva, prova e disattiva', async () => {
  expect(await enablePush()).toBe('on');
  const { endpoint } = current!;
  await testPush();
  expect(posts.at(-1)).toEqual({ test: endpoint });
  expect(await disablePush()).toBe('off');
  expect(posts.at(-1)).toEqual({ remove: endpoint });
  posts.length = 0;
  await syncPush(); // disattivate apposta: non si riattivano da sole
  expect(await pushState()).toBe('off');
  expect(posts).toEqual([]);
});

it("all'avvio rifà l'iscrizione se il telefono l'ha persa o la chiave è cambiata", async () => {
  await enablePush();
  current = null;
  await syncPush();
  expect(posts.at(-1)).toEqual({ subscription: { endpoint: current!.endpoint } });
  const before = current!.endpoint;
  await syncPush();
  expect(current!.endpoint).toBe(before); // tutto a posto: resta la stessa
  serverKey = 'BBBB';
  await syncPush();
  expect(current!.endpoint).not.toBe(before);
});
