/**
 * Notifiche push sul telefono (Web Push), uguali sul server del PC e su Cloudflare.
 *
 * Ogni dispositivo che le attiva ci dà un indirizzo del servizio push del suo
 * browser (Google, Apple, Mozilla, Microsoft) e le chiavi per cifrare i messaggi.
 * Cifratura: RFC 8291; firma del server (VAPID): RFC 8292. Le chiavi del server
 * si creano da sole la prima volta e restano nell'archivio degli account.
 */

import type { AccountStore, PublicAccount } from './accounts';
import { AccountError } from './accounts';

export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushMessage {
  title: string;
  body: string;
  /** Pagina da aprire toccando la notifica. */
  url: string;
  /** Una notifica con lo stesso tag sostituisce la precedente. */
  tag: string;
}

/** Stanza appena creata da un campionato, da annunciare agli altri partecipanti. */
export interface RoomOpened {
  championship: string;
  room: string;
  by: string;
}

interface StoredSubscription extends PushSubscriptionData {
  username: string;
  /** Sito da cui sono state attivate: identifica chi manda le notifiche. */
  site: string;
}

// Definiti qui perché Node, browser e Cloudflare li chiamano in modi diversi.
type CryptoKeyOf = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
interface KeyPair {
  publicKey: CryptoKeyOf;
  privateKey: CryptoKeyOf;
}
interface PrivateJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  d: string;
}

interface VapidKeys {
  privateJwk: PrivateJwk;
  publicKey: string;
}

const VAPID_KEY = 'push-vapid';
const PREFIX = 'push:';
/** Dopo dieci minuti l'invito a una partita non serve più. */
const TTL_SECONDS = 600;
/** Solo i servizi push dei browser: il server non deve contattare indirizzi qualsiasi. */
const PUSH_HOSTS = ['googleapis.com', 'google.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'];

const utf8 = (s: string) => new TextEncoder().encode(s);

export function toB64url(b: Uint8Array): string {
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Cifra il testo per un dispositivo (`fixed` serve solo ai test, per l'esempio dello standard). */
export async function encryptPush(
  plaintext: Uint8Array,
  keys: PushSubscriptionData['keys'],
  fixed?: { pair: KeyPair; salt: Uint8Array<ArrayBuffer> },
): Promise<Uint8Array<ArrayBuffer>> {
  const deviceRaw = fromB64url(keys.p256dh);
  const device = await crypto.subtle.importKey('raw', deviceRaw, ECDH, false, []);
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as KeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ourRaw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
  // I tipi di Cloudflare chiamano "public" in un altro modo, ma il nome vero è questo.
  const derive = { name: 'ECDH', public: device } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(derive, pair.privateKey, 256));

  const ikm = await hkdf(fromB64url(keys.auth), shared, concat(utf8('WebPush: info\0'), deviceRaw, ourRaw), 32);
  const cek = await hkdf(salt, ikm, concat(utf8('Content-Encoding: aes128gcm\0')), 16);
  const nonce = await hkdf(salt, ikm, concat(utf8('Content-Encoding: nonce\0')), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = concat(plaintext, new Uint8Array([2]));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, data));
  // Intestazione: sale, dimensione del blocco (4096), lunghezza della chiave, chiave.
  return concat(salt, new Uint8Array([0, 0, 16, 0, ourRaw.length]), ourRaw, sealed);
}

async function vapidHeader(keys: VapidKeys, endpoint: string, site: string): Promise<string> {
  const part = (o: object) => toB64url(utf8(JSON.stringify(o)));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp, sub: site })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, ECDSA, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${toB64url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

function checkSubscription(value: unknown): PushSubscriptionData {
  const s = (value ?? {}) as Partial<PushSubscriptionData>;
  const bad = () => new AccountError('Notifiche: dati del dispositivo non validi');
  if (typeof s.endpoint !== 'string' || s.endpoint.length > 1024) throw bad();
  const { p256dh, auth } = s.keys ?? ({} as Partial<PushSubscriptionData['keys']>);
  if (typeof p256dh !== 'string' || typeof auth !== 'string') throw bad();
  try {
    const url = new URL(s.endpoint);
    const known = PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
    if (url.protocol !== 'https:' || url.port || !known) throw bad();
    if (fromB64url(p256dh).length !== 65 || fromB64url(auth).length !== 16) throw bad();
  } catch {
    throw bad();
  }
  return { endpoint: s.endpoint, keys: { p256dh, auth } };
}

async function subscriptionKey(endpoint: string): Promise<string> {
  return PREFIX + toB64url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(endpoint))));
}

export class PushService {
  private vapidKeys: Promise<VapidKeys> | null = null;

  constructor(
    private store: AccountStore,
    private post: (url: string, init: RequestInit) => Promise<{ status: number }> = (url, init) => fetch(url, init),
  ) {}

  private vapid(): Promise<VapidKeys> {
    this.vapidKeys ??= this.loadVapid().catch((e) => {
      this.vapidKeys = null;
      throw e;
    });
    return this.vapidKeys;
  }

  private async loadVapid(): Promise<VapidKeys> {
    const saved = await this.store.get<VapidKeys>(VAPID_KEY);
    if (saved) return saved;
    const pair = (await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])) as KeyPair;
    const { kty, crv, x, y, d } = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as PrivateJwk;
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const keys: VapidKeys = { privateJwk: { kty, crv, x, y, d }, publicKey: toB64url(raw) };
    await this.store.putAll({ [VAPID_KEY]: keys });
    return keys;
  }

  async publicKey(): Promise<string> {
    return (await this.vapid()).publicKey;
  }

  /** Un dispositivo riceve le notifiche di un solo account: l'ultimo che le ha attivate. */
  async subscribe(username: string, value: unknown, site: string): Promise<void> {
    const s = checkSubscription(value);
    await this.store.putAll({ [await subscriptionKey(s.endpoint)]: { ...s, username, site } satisfies StoredSubscription });
  }

  async unsubscribe(endpoint: unknown): Promise<void> {
    if (typeof endpoint === 'string') await this.store.delete(await subscriptionKey(endpoint));
  }

  /** Manda la notifica a tutti i dispositivi di questi account; restituisce quanti l'hanno accettata. */
  async notify(usernames: string[], message: PushMessage): Promise<number> {
    const to = new Set(usernames);
    const subs = (await this.store.list<StoredSubscription>(PREFIX)).filter((s) => to.has(s.username));
    const results = await Promise.all(
      subs.map((s) =>
        this.sendTo(s, message).catch((e) => {
          console.error('Notifica non inviata:', e);
          return false;
        }),
      ),
    );
    return results.filter(Boolean).length;
  }

  /** Notifica di prova a un dispositivo dell'account; se non parte, spiega perché. */
  async test(username: string, endpoint: unknown): Promise<void> {
    const s =
      typeof endpoint === 'string' ? await this.store.get<StoredSubscription>(await subscriptionKey(endpoint)) : undefined;
    const retry = 'disattiva e riattiva le notifiche';
    if (!s || s.username !== username) throw new AccountError(`Questo dispositivo non risulta attivo: ${retry}`);
    const ok = await this.sendTo(s, {
      title: 'Le notifiche funzionano!',
      body: 'Ti avviseremo così quando qualcuno apre una partita.',
      url: '/',
      tag: 'prova',
    });
    if (!ok) throw new AccountError(`Il servizio del telefono ha rifiutato la notifica: ${retry}`, 502);
  }

  private async sendTo(s: StoredSubscription, message: PushMessage): Promise<boolean> {
    const { status } = await this.post(s.endpoint, {
      method: 'POST',
      headers: {
        authorization: await vapidHeader(await this.vapid(), s.endpoint, s.site),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(TTL_SECONDS),
        urgency: 'high',
      },
      body: await encryptPush(utf8(JSON.stringify(message)), s.keys),
    });
    // 404 e 410: il dispositivo ha disattivato le notifiche o tolto l'app.
    if (status === 404 || status === 410) await this.unsubscribe(s.endpoint);
    else if (status >= 300) console.error(`Notifica rifiutata (${status}) da ${new URL(s.endpoint).hostname}`);
    return status < 300;
  }

  /** Avvisa gli altri partecipanti del campionato che c'è una stanza aperta. */
  async roomOpened(
    { championship, room, by }: RoomOpened,
    champs: { get(code: string): Promise<{ name: string; members: { account?: string }[] }> },
  ): Promise<number> {
    const c = await champs.get(championship);
    const members = c.members.flatMap((m) => (m.account ? [m.account] : []));
    if (!members.includes(by)) return 0;
    return this.notify(
      members.filter((m) => m !== by),
      {
        title: `${by} ha aperto una partita`,
        body: `Campionato ${c.name} · tocca per entrare`,
        url: `/?stanza=${room}&entra=1`,
        tag: `campionato-${championship}`,
      },
    );
  }
}

export const PUSH_PATH = '/api/push';

/**
 * API delle notifiche:
 * - GET  /api/push                  chiave pubblica del server
 * - POST /api/push {subscription}   attiva su questo dispositivo (serve l'accesso)
 * - POST /api/push {test}           manda una notifica di prova a questo dispositivo (serve l'accesso)
 * - POST /api/push {remove}         disattiva (chi conosce l'indirizzo è il dispositivo stesso)
 */
export async function handlePushRequest(
  push: PushService,
  accounts: { bySession(session: unknown): Promise<PublicAccount | null> },
  request: Request,
): Promise<Response> {
  const reply = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  try {
    if (request.method === 'GET') return reply({ key: await push.publicKey() });
    if (request.method !== 'POST') throw new AccountError('Metodo non valido', 405);
    const text = await request.text();
    if (text.length > 4096) throw new AccountError('Richiesta troppo grande', 413);
    let body: Record<string, unknown>;
    try {
      body = (JSON.parse(text || '{}') ?? {}) as Record<string, unknown>;
    } catch {
      throw new AccountError('Richiesta non valida');
    }
    if (body.remove !== undefined) {
      await push.unsubscribe(body.remove);
      return reply({});
    }
    const me = await accounts.bySession((request.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
    if (!me) throw new AccountError('Accedi al tuo account per ricevere le notifiche', 401);
    if (body.test !== undefined) {
      await push.test(me.username, body.test);
      return reply({});
    }
    // I servizi push vogliono un indirizzo https di chi manda: basta quello del sito.
    const { protocol, origin } = new URL(request.url);
    await push.subscribe(me.username, body.subscription, protocol === 'https:' ? origin : 'https://localhost');
    return reply({});
  } catch (e) {
    if (e instanceof AccountError) return reply({ error: e.message }, e.status);
    console.error('Errore notifiche:', e);
    return reply({ error: 'Errore del server' }, 500);
  }
}
