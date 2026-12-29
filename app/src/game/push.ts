/** Notifiche sul telefono: attivazione e disattivazione su questo dispositivo. */
import { toB64url } from '@danilobot/engine';
import { api, loadAccount } from './account';

export type PushState = 'on' | 'off' | 'denied' | 'ios' | 'unsupported';

const supported = () =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  // Su iPhone le notifiche esistono solo nell'app aggiunta alla schermata Home.
  if (!supported()) return isIos() ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentSubscription()) ? 'on' : 'off';
}

/** Le notifiche sono state attivate qui: se il telefono perde l'iscrizione, va rifatta. */
const WANTED_KEY = 'danilobot.push.v1';

/** Subito dopo l'installazione il service worker può non essere ancora pronto: lo si aspetta un po'. */
async function readyWorker(): Promise<ServiceWorkerRegistration> {
  const late = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("L'app non è ancora pronta: chiudila, riaprila e riprova")), 10_000),
  );
  return Promise.race([navigator.serviceWorker.ready, late]);
}

/** Nuova iscrizione con la chiave attuale del server; il permesso deve già esserci. */
async function subscribe(reg: ServiceWorkerRegistration, key: string): Promise<void> {
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await api('/api/push', { subscription: subscription.toJSON() });
  } catch (e) {
    await subscription.unsubscribe();
    throw e;
  }
  localStorage.setItem(WANTED_KEY, 'on');
}

/** Da chiamare al tocco di un tasto: il telefono chiede il permesso. */
export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState();
  const reg = await readyWorker();
  const { key } = await api<{ key: string }>('/api/push');
  await subscribe(reg, key);
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  localStorage.removeItem(WANTED_KEY);
  const subscription = await currentSubscription();
  if (subscription) {
    await subscription.unsubscribe();
    // Se questa richiesta non arriva, il server se ne accorge al primo invio.
    await api('/api/push', { remove: subscription.endpoint }).catch(() => undefined);
  }
  return pushState();
}

/** Fa mandare dal server una notifica vera a questo dispositivo. */
export async function testPush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) throw new Error('Questo dispositivo non è più attivo: riattiva le notifiche');
  await api('/api/push', { subscription: subscription.toJSON() });
  await api('/api/push', { test: subscription.endpoint });
}

/**
 * All'avvio: il server deve avere l'indirizzo giusto di questo dispositivo. Se
 * il telefono ha perso l'iscrizione, o la chiave del server è cambiata, si rifà.
 */
export async function syncPush(): Promise<void> {
  if (!loadAccount() || !supported() || Notification.permission !== 'granted') return;
  const subscription = await currentSubscription();
  if (!subscription && !localStorage.getItem(WANTED_KEY)) return;
  const { key } = await api<{ key: string }>('/api/push');
  const used = subscription?.options.applicationServerKey;
  if (!subscription || (used && toB64url(new Uint8Array(used)) !== key)) {
    await subscribe(await readyWorker(), key);
    return;
  }
  localStorage.setItem(WANTED_KEY, 'on');
  await api('/api/push', { subscription: subscription.toJSON() });
}
