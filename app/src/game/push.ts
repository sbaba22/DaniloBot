/** Notifiche sul telefono: attivazione e disattivazione su questo dispositivo. */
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

/** Da chiamare al tocco di un tasto: il telefono chiede il permesso. */
export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState();
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error("L'app non è ancora pronta: chiudila, riaprila e riprova");
  const { key } = await api<{ key: string }>('/api/push');
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await api('/api/push', { subscription: subscription.toJSON() });
  } catch (e) {
    await subscription.unsubscribe();
    throw e;
  }
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    await subscription.unsubscribe();
    // Se questa richiesta non arriva, il server se ne accorge al primo invio.
    await api('/api/push', { remove: subscription.endpoint }).catch(() => undefined);
  }
  return pushState();
}

/** All'avvio: il telefono può aver cambiato indirizzo, il server deve avere quello giusto. */
export async function syncPush(): Promise<void> {
  if (!loadAccount()) return;
  const subscription = await currentSubscription();
  if (subscription) await api('/api/push', { subscription: subscription.toJSON() });
}
