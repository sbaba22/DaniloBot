import { ACE_OF_COINS, BACKS, rankOf, suitOf } from '@danilobot/engine';
import { useBack } from '../game/appearance';
import { DeckId, deckImage, useDeck } from '../game/deck';

const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', 'F', 'C', 'R'];
const SUIT_COLORS = ['#3d7a3d', '#2c5f9e', '#c0392b', '#b8860b'];

/** Icone dei semi: 0 Bastoni, 1 Spade, 2 Coppe, 3 Denari. */
export function SuitIcon({ suit, size = 28 }: { suit: number; size?: number }) {
  const color = SUIT_COLORS[suit];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {suit === 0 && (
        <g fill={color}>
          <path d="M19 3c3 0 5 2.5 4.5 5.5L15 29c-.6 1.4-2.6 1.4-3-.2-.3-1 0-1.6.4-2.6L18 8c-1-.3-1.6-1.3-1.4-2.4C16.8 4 17.8 3 19 3z" />
          <circle cx="14" cy="17" r="2" />
          <circle cx="20" cy="12" r="1.6" />
        </g>
      )}
      {suit === 1 && (
        <g fill={color}>
          <path d="M16 2l3 4v15h-6V6z" />
          <rect x="9" y="20" width="14" height="3" rx="1.5" />
          <rect x="14.5" y="23" width="3" height="5" />
          <circle cx="16" cy="29" r="2" />
        </g>
      )}
      {suit === 2 && (
        <g fill={color}>
          <path d="M7 5h18c0 7-3 11-7.5 12v6H22v3H10v-3h4.5v-6C10 16 7 12 7 5z" />
        </g>
      )}
      {suit === 3 && (
        <g>
          <circle cx="16" cy="16" r="12" fill={color} />
          <circle cx="16" cy="16" r="7.5" fill="none" stroke="#fff6d5" strokeWidth="2.2" />
          <circle cx="16" cy="16" r="2.5" fill="#fff6d5" />
        </g>
      )}
    </svg>
  );
}

interface CardProps {
  /** null = carta coperta */
  card: number | null;
  aceHigh?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  disabled?: boolean;
  highlight?: boolean;
  label?: string;
  /** Mazzo da usare al posto di quello scelto (per le anteprime). */
  deck?: DeckId;
  /** Dorso, se la carta è coperta; di base quello scelto da me. */
  back?: string | null;
}

export function Card({ card, aceHigh, size = 'md', onClick, disabled, highlight, label, deck: deckProp, back }: CardProps) {
  const chosenDeck = useDeck();
  const myBack = useBack();
  const design = card === null ? (BACKS.find((b) => b.id === (back ?? myBack)) ?? BACKS[0]) : null;
  const deck = deckProp ?? chosenDeck;
  const image = card !== null && deck !== 'minimal';
  const cls = `card card-${size}${design ? ` card-back back-${design.id}` : ''}${image ? ' card-image' : ''}${
    onClick && !disabled ? ' card-clickable' : ''
  }${highlight ? ' card-highlight' : ''}${disabled ? ' card-disabled' : ''}`;

  const aceTag = card === ACE_OF_COINS && aceHigh !== undefined && (
    <span className={`card-ace-tag ${aceHigh ? 'high' : 'low'}`}>{aceHigh ? 'ALTO' : 'BASSO'}</span>
  );

  const content =
    card === null ? (
      design?.image ? (
        <img className="card-back-img" src={`/backs/${design.id}.webp`} alt="" draggable={false} />
      ) : (
        <div className="card-back-pattern">{design?.emblem && <span className="card-emblem">{design.emblem}</span>}</div>
      )
    ) : deck !== 'minimal' ? (
      <>
        <img className="card-img" src={deckImage(deck, card)} alt="" draggable={false} />
        {/* Indice d'angolo: le carte regionali non ce l'hanno, ma in piccolo serve. */}
        <span className="card-index" style={{ color: SUIT_COLORS[suitOf(card)] }}>
          {RANK_LABELS[rankOf(card)]}
        </span>
        {aceTag}
      </>
    ) : (
      <>
        <span className="card-rank" style={{ color: SUIT_COLORS[suitOf(card)] }}>
          {RANK_LABELS[rankOf(card)]}
        </span>
        <span className="card-suit">
          <SuitIcon suit={suitOf(card)} size={size === 'sm' ? 18 : size === 'md' ? 28 : 40} />
        </span>
        {aceTag}
      </>
    );

  return onClick ? (
    <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-label={label}>
      {content}
    </button>
  ) : (
    <div className={cls} aria-label={label}>
      {content}
    </div>
  );
}
