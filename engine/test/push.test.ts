import { describe, expect, it } from 'vitest';
import { AccountService, AccountStore } from '../src/accounts';
import { ChampionshipService } from '../src/championships';
import { PushService, encryptPush, fromB64url, handlePushRequest, toB64url } from '../src/push';

const text = (b: Uint8Array) => new TextDecoder().decode(b);

function memoryStore() {
  const data = new Map<string, unknown>();
  const store: AccountStore = {
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    putAll: async (e) => void Object.entries(e).forEach(([k, v]) => data.set(k, structuredClone(v))),
    delete: async (k) => void data.delete(k),
    list: async <T>(p: string) => [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as T),
  };
  return { data, store };
}

const device = (n: number, host = 'fcm.googleapis.com') => ({
  endpoint: `https://${host}/send/${n}`,
  keys: {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  },
});

describe('notifiche push', () => {
  it("la cifratura coincide con l'esempio dello standard (RFC 8291, sezione 5)", async () => {
    const pub = fromB64url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      x: toB64url(pub.slice(1, 33)),
      y: toB64url(pub.slice(33)),
    };
    const pair = {
      publicKey: await crypto.subtle.importKey('raw', pub, curve, true, []),
      privateKey: await crypto.subtle.importKey('jwk', jwk, curve, false, ['deriveBits']),
    };
    const out = await encryptPush(
      new TextEncoder().encode('When I grow up, I want to be a watermelon'),
      device(1).keys,
      { pair, salt: fromB64url('DGv6ra1nlYgDCS1FRnbzlw') },
    );
    expect(toB64url(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
        'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
        'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('avvisa gli altri partecipanti, con firma valida, e dimentica i dispositivi spariti', async () => {
    const { data, store } = memoryStore();
    const accounts = new AccountService(store);
    for (const u of ['Anna', 'Bruno', 'Carla', 'Dario']) await accounts.register(u, 'password1');
    const champs = new ChampionshipService(store);
    const { code } = await champs.create({ username: 'Anna', elo: 1000, sd: 1, games: 0, wins: 0 }, 'Natale');
    for (const u of ['Bruno', 'Carla']) await champs.act({ username: 'Anna' }, code, { action: 'addMember', username: u });

    const posts: { url: string; headers: Record<string, string> }[] = [];
    const push = new PushService(store, async (url, init) => {
      posts.push({ url, headers: init.headers as Record<string, string> });
      return { status: url.endsWith('/3') ? 410 : 201 };
    });
    const site = 'https://gioco.example';
    await push.subscribe('Anna', device(1), site);
    await push.subscribe('Bruno', device(2), site);
    await push.subscribe('Carla', device(3), site);
    await push.subscribe('Dario', device(4), site); // non è nel campionato
    const open = { championship: code, room: 'ABCD', by: 'Anna' };
    expect(await push.roomOpened(open, champs)).toBe(1);
    expect(posts.map((p) => p.url).sort()).toEqual([device(2).endpoint, device(3).endpoint]);

    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(posts[0].headers.authorization)!;
    const [head, claims, signature] = jwt.split('.');
    expect(JSON.parse(text(fromB64url(claims)))).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: site });
    const alg = { name: 'ECDSA', namedCurve: 'P-256' };
    const key = await crypto.subtle.importKey('raw', fromB64url(k), alg, false, ['verify']);
    const signed = new TextEncoder().encode(`${head}.${claims}`);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64url(signature), signed)).toBe(true);
    // Le chiavi restano le stesse dopo un riavvio.
    expect(await new PushService(store).publicKey()).toBe(k);

    posts.length = 0;
    await push.roomOpened(open, champs);
    expect(posts.map((p) => p.url)).toEqual([device(2).endpoint]); // Carla dimenticata
    await push.subscribe('Dario', device(2), site); // stesso telefono, altro account
    expect(await push.roomOpened(open, champs)).toBe(0);
    expect(await push.roomOpened({ ...open, by: 'Dario' }, champs)).toBe(0);
    expect([...data.keys()].filter((x) => x.startsWith('push:'))).toHaveLength(3);
  });

  it('notifica di prova: solo ai propri dispositivi, e dice se non parte', async () => {
    const { store } = memoryStore();
    let status = 201;
    const posts: string[] = [];
    const push = new PushService(store, async (url) => {
      posts.push(url);
      return { status };
    });
    await push.subscribe('Anna', device(1), 'https://gioco.example');
    await push.test('Anna', device(1).endpoint);
    expect(posts).toEqual([device(1).endpoint]);
    await expect(push.test('Bruno', device(1).endpoint)).rejects.toThrow('non risulta attivo');
    status = 403;
    await expect(push.test('Anna', device(1).endpoint)).rejects.toThrow('rifiutato');
    status = 410;
    await expect(push.test('Anna', device(1).endpoint)).rejects.toThrow('rifiutato');
    await expect(push.test('Anna', device(1).endpoint)).rejects.toThrow('non risulta attivo');
  });

  it("API: serve l'accesso e si accettano solo i servizi push veri", async () => {
    const { data, store } = memoryStore();
    const accounts = new AccountService(store);
    const { session } = await accounts.register('Anna', 'password1');
    const push = new PushService(store);
    const call = (body?: object, auth = session) =>
      handlePushRequest(
        push,
        accounts,
        new Request('https://gioco.example/api/push', {
          method: body ? 'POST' : 'GET',
          headers: { authorization: `Bearer ${auth}` },
          body: body && JSON.stringify(body),
        }),
      );
    const saved = () => [...data.keys()].filter((x) => x.startsWith('push:')).length;
    const reply = (await (await call()).json()) as Record<string, string>;
    expect(Object.keys(reply)).toEqual(['key']);
    expect(fromB64url(reply.key)).toHaveLength(65);
    expect((await call({ subscription: device(1) }, 'x')).status).toBe(401);
    for (const host of ['localhost', '10.0.0.1', 'evilgoogleapis.com', 'web.push.apple.com.evil.it']) {
      expect((await call({ subscription: device(1, host) })).status).toBe(400);
    }
    expect((await call({ subscription: { endpoint: 'https://fcm.googleapis.com/x' } })).status).toBe(400);
    expect(saved()).toBe(0);
    expect((await call({ subscription: device(1, 'web.push.apple.com') })).status).toBe(200);
    expect(saved()).toBe(1);
    expect((await call({ remove: device(1, 'web.push.apple.com').endpoint }, '')).status).toBe(200);
    expect(saved()).toBe(0);
  });
});
