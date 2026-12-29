# DaniloBot

App per giocare a "Denari, coppe, spade, bastoni" (detto anche "Danilo corre senza braccia"), da telefono o da computer:

- contro i bot, con suggerimenti sulla mossa migliore;
- in multiplayer con gli amici, in stanze con codice, link o QR code;
- in partite classificate, con account e punteggio Elo.

Le carte si possono mostrare in stile minimal oppure come napoletane o
piacentine (immagini di pubblico dominio da Wikimedia Commons, vedi
`app/public/decks/CREDITS.md`).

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
│   │   ├── inference.ts    # deduzione delle carte avversarie
│   │   ├── ismcts.ts       # motore di ricerca ISMCTS
│   │   ├── exact.ts        # finale esatto (spento di default)
│   │   ├── bots.ts         # interfaccia comune dei bot
│   │   ├── arena.ts        # partite complete tra bot
│   │   ├── bench.ts        # confronto a coppie tra bot
│   │   ├── protocol.ts     # messaggi tra app e server
│   │   ├── room.ts         # logica delle stanze multiplayer
│   │   ├── records.ts      # registro delle partite
│   │   ├── accounts.ts     # account, sessioni e password
│   │   └── elo.ts          # calcolo dell'Elo
│   ├── scripts/            # arena e bench da riga di comando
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

Le distribuzioni non sono tutte ugualmente probabili: il motore dà più peso a
quelle che spiegano meglio le dichiarazioni e le giocate viste finora
(`engine/src/inference.ts`).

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

L'app installata sul telefono si aggiorna da sola: scarica la versione nuova
quando la apri con internet attivo, e la usa dalla volta dopo che la chiudi e
la riapri.

### Account ed Elo

Chi si registra (nome utente e password) può giocare partite classificate: solo
persone, da 3 a 6, senza suggerimenti. La partita vale come un duello contro
ogni avversario in base all'ordine di arrivo; chi viene eliminato nello stesso
round pareggia. Si parte da 1000 e nelle prime 10 partite le variazioni sono
doppie (`engine/src/elo.ts`).

Ci sono 3 minuti per mossa: se scadono, o se qualcuno lascia la partita, un bot
gioca al suo posto finché non rientra (con il codice della stanza, anche da un
altro dispositivo).

Non c'è recupero automatico della password: la reimposta l'amministratore.

```bash
npx wrangler secret put ADMIN_SECRET     # una volta sola, da worker/: scegli un segreto lungo
ADMIN_SECRET=... npm run reset-password -- https://danilobot.<...>.workers.dev nomeutente
```

### Classifica e campionati

I punti non si aggiornano partita per partita come nell'Elo classico: a ogni
partita classificata si ricalcolano da tutto lo storico (modello di
Bradley-Terry sulla scala dell'Elo, con una stima di partenza "tutti a 1000").
Così l'ordine delle partite non conta e chi ha giocato poco si sposta poco;
il "±" mostra quanto il punteggio è ancora incerto (`engine/src/elo.ts`).

I campionati raccolgono partite giocate dal vivo, inserite a mano (giocatori,
ordine di arrivo, data), e partite multiplayer giocate nell'app: quelle create
dal campionato ("Gioca una partita") si aggiungono da sole quando finiscono, le
altre si scelgono dallo storico (l'ordine di arrivo si ricava dai round). Tutti i partecipanti hanno
un account; ognuno può aggiungere e correggere le partite. Contano solo nella
classifica del loro campionato (`engine/src/championships.ts`). Chi ha creato un
campionato può concluderlo: vince il primo in classifica tra chi ha giocato almeno 10
partite.

### Notifiche

Chi attiva le notifiche (schermata Impostazioni) viene avvisato quando qualcuno
crea una partita in un suo campionato; toccando l'avviso si entra nella stanza.
Il tasto "Invia una prova" fa partire una notifica vera verso quel dispositivo.
Su iPhone serve iOS 16.4 o successivo e l'app aggiunta alla schermata Home.
Non c'è niente da configurare: le chiavi si creano da sole la prima volta
(`engine/src/push.ts`). Servono https o `localhost`.

### Chat

Nelle stanze multiplayer c'è una chat (tasto 💬), dalla sala d'attesa al
riepilogo finale: testo libero o frasi rapide, che si cambiano in
Personalizza (quelle di partenza sono in `app/src/game/quickPhrases.ts`). La stanza tiene solo gli ultimi 30 messaggi e
non li salva nello storico. Durante la partita i messaggi compaiono come fumetti
accanto a chi li manda.

### Personalizzazione e sblocchi

In Personalizza si scelgono tavolo, dorso, mazzo e frasi rapide. Alcuni dorsi
si sbloccano con prove di abilità nelle partite classificate, libere o di
campionato (non contano quelle in cui un bot ha sostituito il giocatore). Obiettivi
in `engine/src/cosmetics.ts`, calcolo in `engine/src/skill.ts`, colori in
`app/src/styles.css`, dorsi illustrati in `app/public/backs/` (non sono nel
repository: senza quei file si vede un dorso a tinta unita). Online ognuno vede il dorso scelto dagli altri.

### Eliminati

Chi è fuori può chiedere a chi gioca ancora di vedere le sue carte. Se accetta,
le vede fino a fine partita (o finché l'altro smette di mostrarle). I bot
accettano sempre. Il server manda le carte solo dopo il consenso.

### Storico e statistiche

Le statistiche personali (`engine/src/stats.ts`) si calcolano dallo storico:
vittorie, dichiarazioni esatte, errori, andamento per numero di carte e
confronto con gli amici.

Ogni dispositivo tiene le partite giocate da lì (contro i bot e multiplayer).
Il server conserva il registro completo di tutte le partite online, ma lo
mostra solo per account: chi ha fatto l'accesso vede anche le partite online
a cui ha partecipato con quell'account da altri dispositivi.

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

Test del multiplayer: servono un server acceso e una cartella dati a parte,
perché creano partite e account veri. Dalla radice, in un terminale:

```bash
DATA_DIR=/tmp/danilobot-prova/games BOT_DELAY_MS=0 TRICK_PAUSE_MS=0 npm run server
```

e in un altro:

```bash
(cd app && MP_URL=http://127.0.0.1:3000 npx vitest run)    # interfaccia
(cd server && npx tsx scripts/smoke.ts)                    # partita normale
(cd server && npx tsx scripts/smoke-ranked.ts)             # partita classificata
(cd server && npx tsx scripts/smoke-championship.ts)       # partite di un campionato
```

Bot disponibili: `random`, `heuristic`, `heuristic2`, `ismcts[:opzioni]`.
Opzioni di `ismcts` separate da `:` — un numero = iterazioni, `noinf` (niente
deduzione), `pool=`, `sharp=`, `noise=` (modello di deduzione), `c=`
(esplorazione), `eps=` (casualità nelle simulazioni), `pol=1|2` (euristica
nelle simulazioni), `exact=N` (finale esatto sotto N carte), `opp=tree|policy`
(come giocano gli avversari nell'albero).

Il finale esatto è spento di default: nelle prove non migliorava il gioco.

## Prossimi passi

- Modello degli avversari più realistico, dai dati delle partite vere

