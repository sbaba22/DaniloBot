# DaniloBot

Solutore per "Denari, coppe, spade, bastoni" (detto anche "Danilo corre senza braccia"): suggerisce la mossa migliore in base alle informazioni disponibili in partita.


## Struttura

```
DaniloBot/
├── app/           # App web installabile (React + Vite, PWA)
├── worker/        # Versione online su Cloudflare (stanze come Durable Objects)
├── server/        # Server per il PC (sviluppo / wifi di casa), stessa logica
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
npm install              # dalla radice del progetto
npm run build            # compila l'app
npm run server           # avvia il server: http://localhost:3000
```

### Online (Cloudflare, gratuito)

Una volta sola: account Cloudflare gratuito, poi `npx wrangler login` dalla
cartella `worker/`. Per pubblicare (anche gli aggiornamenti):

```bash
npm run deploy           # compila l'app e la pubblica con il server online
```

Si gioca da `https://danilobot.<tuo-sottodominio>.workers.dev`: crea una stanza
e condividi il link o il QR code.

### Account ed Elo

Chi si registra (nome utente e password) può giocare partite classificate: solo
persone, da 3 a 6, senza suggerimenti. La partita vale come un duello contro
ogni avversario in base all'ordine di arrivo; chi esce nello stesso round
pareggia. Si parte da 1000 e nelle prime 10 partite le variazioni sono doppie
(`engine/src/elo.ts`). Ci sono 3 minuti per mossa:
se scadono, o se qualcuno esce, un bot gioca al suo posto finché non rientra
(con il codice della stanza, anche da un altro dispositivo).

Non c'è recupero automatico della password: la reimposta l'amministratore.

```bash
npx wrangler secret put ADMIN_SECRET     # una volta sola, da worker/: scegli un segreto lungo
ADMIN_SECRET=... npm run reset-password -- https://danilobot.<...>.workers.dev nomeutente
```

### Sviluppo

Sviluppo dell'app con ricarica automatica: `npm run server` in un terminale e
`npm run dev` in un altro (http://localhost:5173).

Test e strumenti del motore (dalla cartella `engine/`):

```bash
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

Il finale esatto è spento di default: nelle prove non migliorava il gioco.

## Prossimi passi

- Campionati e classifiche dal registro delle partite
- Modello degli avversari più realistico, dai dati delle partite vere

This project was made for fun. Not much fun was had making it.