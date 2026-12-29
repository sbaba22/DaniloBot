import { useEffect, useState } from 'react';
import { BACKS, type ChampSummary, type Cosmetic, FELTS, type SkillStats, makeCard, skillStats } from '@danilobot/engine';
import { Card } from '../components/Card';
import { setBack, setFelt, useBack, useFelt } from '../game/appearance';
import { fetchMyChampionships } from '../game/championships';
import { DECKS, setDeck, useDeck } from '../game/deck';
import { PHRASES_MAX, PHRASE_LENGTH, loadPhrases, savePhrases } from '../game/quickPhrases';
import { type CosmeticKind, saveUnlocks, unlockedKeys } from '../game/unlocks';
import { useRecords } from '../game/useRecords';

/** Carte d'esempio: Asso di Denari, Sette di Coppe, Cavallo di Spade, Re di Bastoni. */
const PREVIEW = [makeCard(3, 0), makeCard(2, 6), makeCard(1, 8), makeCard(0, 9)];

export function Customize({ onBack }: { onBack: () => void }) {
  const deck = useDeck();
  const felt = useFelt();
  const back = useBack();
  const { all, account, status } = useRecords();
  const [champs, setChamps] = useState<ChampSummary[]>([]);
  useEffect(() => {
    if (account) fetchMyChampionships().then(setChamps, () => undefined);
  }, [account]);
  const stats = skillStats(all, account?.username ?? null, champs);
  const unlocked = unlockedKeys(stats);
  const keys = [...unlocked].sort().join();
  useEffect(() => saveUnlocks(keys.split(',')), [keys]);

  return (
    <div className="page">
      <header className="page-header">
        <button type="button" className="link" onClick={onBack}>
          ← Indietro
        </button>
        <h2>Personalizza</h2>
      </header>
      <p className="muted">
        I dorsi con il lucchetto si sbloccano con prove di abilità. Contano solo le partite classificate, libere o di
        campionato, giocate senza che un bot ti sostituisca.
        {!account && ' Per giocarle serve un account.'}
      </p>
      {status === 'loading' && <p className="muted">Carico le partite online per gli sblocchi…</p>}

      <h3>Tavolo</h3>
      <Options kind="felt" items={FELTS} chosen={felt} onChoose={setFelt} stats={stats} unlocked={unlocked} />

      <h3>Dorso delle tue carte</h3>
      <div className="back-preview">
        <div className="fan">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="fan-slot">
              <Card card={null} size="sm" />
            </div>
          ))}
        </div>
        <small className="muted">Così gli altri vedono le tue carte nelle partite online. Tu vedi i dorsi scelti da loro.</small>
      </div>
      <Options kind="back" items={BACKS} chosen={back} onChoose={setBack} stats={stats} unlocked={unlocked} />

      <Phrases />

      <h3>Mazzo di carte</h3>
      <div className="deck-options" role="radiogroup" aria-label="Mazzo di carte">
        {DECKS.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={deck === d.id}
            className={`deck-option${deck === d.id ? ' active' : ''}`}
            onClick={() => setDeck(d.id)}
          >
            <span className="deck-option-title">
              {d.label}
              {deck === d.id && <span>✓</span>}
            </span>
            <small className="muted">{d.description}</small>
            <span className="deck-preview">
              {PREVIEW.map((c) => (
                <Card key={c} card={c} size="lg" deck={d.id} />
              ))}
            </span>
          </button>
        ))}
      </div>
      <small className="muted">
        Le immagini delle carte regionali vengono da Wikimedia Commons (pubblico dominio).
      </small>
    </div>
  );
}

function Options({
  kind,
  items,
  chosen,
  onChoose,
  stats,
  unlocked,
}: {
  kind: CosmeticKind;
  items: Cosmetic[];
  chosen: string;
  onChoose: (id: string) => void;
  stats: SkillStats;
  unlocked: Set<string>;
}) {
  return (
    <div className="cosmetics" role="radiogroup" aria-label={kind === 'felt' ? 'Tavolo' : 'Dorso delle carte'}>
      {items.map((c) => {
        const open = unlocked.has(`${kind}:${c.id}`);
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={chosen === c.id}
            className={`cosmetic${chosen === c.id ? ' active' : ''}${open ? '' : ' locked'}`}
            disabled={!open}
            onClick={() => onChoose(c.id)}
          >
            {kind === 'felt' ? <span className="felt-swatch" data-felt={c.id} /> : <Card card={null} size="lg" back={c.id} />}
            <strong>
              {open ? '' : '🔒 '}
              {c.label}
              {chosen === c.id ? ' ✓' : ''}
            </strong>
            {!open && c.goal && (
              <small>
                {c.goal.text} ({Math.min(c.goal.progress(stats), c.goal.target)}/{c.goal.target})
              </small>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Phrases() {
  const [phrases, setPhrases] = useState(loadPhrases);
  const change = (next: string[]) => {
    setPhrases(next);
    savePhrases(next);
  };
  return (
    <section className="panel">
      <h3>Frasi rapide della chat</h3>
      <small className="muted">Si mandano con un tocco durante le partite online.</small>
      {phrases.map((p, i) => (
        <div key={i} className="row">
          <input
            className="text-input"
            value={p}
            maxLength={PHRASE_LENGTH}
            aria-label={`Frase ${i + 1}`}
            placeholder="Scrivi una frase…"
            onChange={(e) => change(phrases.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button type="button" aria-label={`Togli la frase ${i + 1}`} onClick={() => change(phrases.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="row">
        <button
          type="button"
          className="grow"
          disabled={phrases.length >= PHRASES_MAX}
          onClick={() => setPhrases([...phrases, ''])}
        >
          Aggiungi
        </button>
        <button
          type="button"
          className="grow"
          onClick={() => {
            if (!confirm('Tornare alle frasi di partenza? Le tue verranno cancellate.')) return;
            savePhrases(null);
            setPhrases(loadPhrases());
          }}
        >
          Ripristina
        </button>
      </div>
    </section>
  );
}
