# DaniloBot

Solutore per "Denari, coppe, spade, bastoni" (detto anche "Danilo corre senza braccia"): suggerisce la mossa migliore in base alle informazioni disponibili in partita.


## Struttura

```
DaniloBot/
├── engine/        # Motore in TypeScript (regole, bot, ricerca, arena)
│   ├── src/
│   │   ├── cards.ts        # carte come interi 0..39 ordinati per forza
│   │   ├── rules.ts        # regole complete del gioco
│   │   ├── observation.ts  # cosa sa ogni giocatore + determinizzazione
│   │   ├── heuristic.ts    # bot euristico (riferimento e simulazioni)
│   │   ├── ismcts.ts       # motore di ricerca ISMCTS
│   │   ├── bots.ts         # interfaccia comune dei bot
│   │   └── arena.ts        # partite complete tra bot
│   ├── scripts/arena.ts    # confronto tra bot da riga di comando
│   └── test/
└── legacy-cpp/    # vecchio solutore C++ (non più mantenuto)
```

## Come funziona il motore

Il gioco è a informazione incompleta. Il motore usa **ISMCTS** (Information Set
Monte Carlo Tree Search): a ogni iterazione campiona una distribuzione delle
carte nascoste compatibile con ciò che il giocatore sa, percorre un unico albero
di ricerca costruito sulle informazioni note e simula il resto del round. Ogni
giocatore nell'albero massimizza il proprio risultato (vite perse nel round,
con penalità per l'eliminazione).

## Uso

Requisiti: Node.js 20+.

```bash
cd engine
npm install
npm test                 # test delle regole e del motore
npm run arena -- --bots ismcts:1000,heuristic,heuristic,heuristic --games 100
```

Confronto preciso a coppie (stessi round, stesse carte, in parallelo):

```bash
npm run bench -- --a ismcts:1000 --b heuristic2 --opp heuristic --rounds 2000
```

Bot disponibili: `random`, `heuristic`, `heuristic2`, `ismcts[:opzioni]`.
Opzioni di `ismcts` separate da `:` — un numero = iterazioni, `noinf` (niente
deduzione), `pool=`, `sharp=`, `noise=` (modello di deduzione), `c=`
(esplorazione), `eps=` (casualità nelle simulazioni), `pol=1|2` (euristica
nelle simulazioni), `exact=N` (finale esatto sotto N carte), `opp=tree|policy`
(come giocano gli avversari nell'albero).

## Prossimi passi

- Ricerca esatta nei finali con poche carte
- Advisor interattivo (suggerisce la mossa durante una partita reale)
- App per telefono (partite in locale e da remoto)

This project was made for fun. Not much fun was had making it.