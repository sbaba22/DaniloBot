/**
 * Aspetto del tavolo e dorsi delle carte, in parte da sbloccare giocando.
 *
 * Gli sblocchi sono prove di abilità nelle partite classificate (skill.ts): li calcola l'app, e il
 * server si fida (tra amici non servono controlli). I colori sono in styles.css.
 */

import { WINNER_MIN_GAMES } from './championships';
import type { SkillStats } from './skill';

export interface Goal {
  text: string;
  target: number;
  progress(s: SkillStats): number;
}

export interface Cosmetic {
  id: string;
  label: string;
  /** Simbolo al centro del dorso. */
  emblem?: string;
  /** Dorso illustrato: il file è app/public/backs/<id>.webp. */
  image?: boolean;
  /** Assente = disponibile da subito. */
  goal?: Goal;
}

const goal = (target: number, text: string, progress: Goal['progress']): Goal => ({ target, text, progress });

/** Gli id restano salvati sui dispositivi: non vanno cambiati. */
export const FELTS: Cosmetic[] = [
  { id: 'verde', label: 'Verde' },
  { id: 'blu', label: 'Blu' },
  { id: 'bordeaux', label: 'Bordeaux' },
  { id: 'viola', label: 'Viola' },
  { id: 'notte', label: 'Notte' },
  { id: 'bronzo', label: 'Bronzo' },
];

export const BACKS: Cosmetic[] = [
  { id: 'classico', label: 'Classico' },
  { id: 'blu', label: 'Blu' },
  { id: 'verde', label: 'Verde' },
  { id: 'arlecchino', label: 'Arlecchino', goal: goal(5, 'Dichiara almeno 5 prese e falle tutte', (s) => s.boldest) },
  { id: 'fulmine', label: 'Fulmine', emblem: '⚡', goal: goal(10, 'Indovina 10 dichiarazioni di fila', (s) => s.exactStreak) },
  { id: 'corona', label: 'Corona', emblem: '👑', goal: goal(3, 'Vinci 3 partite di fila', (s) => s.winStreak) },
  {
    id: 'joker',
    label: 'Joker',
    image: true,
    goal: goal(3, "Non perdere vite per 3 volte di fila quando ricevi l'Asso di Denari", (s) => s.aceStreak),
  },
  {
    id: 'soli',
    label: 'Soli',
    image: true,
    goal: goal(3, 'Per 3 round da 1 carta di fila non perdere vite mentre qualcun altro ne perde', (s) => s.oneCardStreak),
  },
  { id: 'vortice', label: 'Vortice', image: true, goal: goal(1100, 'Raggiungi 1100 punti Elo', (s) => s.eloPeak) },
  { id: 'sfera', label: 'Sfera', image: true, goal: goal(1150, 'Raggiungi 1150 punti Elo', (s) => s.eloPeak) },
  { id: 'pietra', label: 'Pietra', image: true, goal: goal(1, `Vinci un campionato (giocando almeno ${WINNER_MIN_GAMES} partite)`, (s) => s.championshipsWon) },
];

export const isUnlocked = (c: Cosmetic, s: SkillStats) => !c.goal || c.goal.progress(s) >= c.goal.target;

/** Dorso ricevuto da un altro dispositivo: undefined se non esiste. */
export const validBack = (id: unknown): string | undefined => BACKS.find((b) => b.id === id)?.id;
