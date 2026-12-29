/** Vibrazione quando tocca a me: preferenza salvata sul dispositivo (di base attiva). */
import { useEffect } from 'react';

const KEY = 'danilobot.vibration.v1';
const PATTERN = [120, 60, 120];

/** Gli iPhone non permettono alle app web di vibrare. */
export const vibrationSupported = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export const vibrationOn = () => localStorage.getItem(KEY) !== 'off';

export function setVibration(on: boolean): void {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  if (on) vibrate(); // fa sentire com'è
}

function vibrate(): void {
  if (vibrationSupported()) navigator.vibrate(PATTERN);
}

export function useTurnVibration(myTurn: boolean): void {
  useEffect(() => {
    if (myTurn && vibrationOn()) vibrate();
  }, [myTurn]);
}
