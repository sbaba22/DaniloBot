# DaniloBot

PWA per il gioco di carte "Denari, coppe, spade, bastoni": contro i bot o in
multiplayer. TypeScript, workspace npm. Testi dell'app e commenti in italiano,
messaggi di commit in inglese.

Leggi solo i file che servono: la mappa qui sotto serve a questo. I dettagli
sulle funzioni (Elo, campionati, notifiche, deploy) sono in `README.md`.

## Mappa

- `engine/src/`: logica condivisa, senza dipendenze da dove gira
  - `rules.ts` regole (descritte in testa al file); `cards.ts` carte 0..39 per forza
  - `observation.ts` ciò che un giocatore vede: unico input di bot e interfaccia
  - `ismcts.ts`, `inference.ts`, `heuristic.ts`, `bots.ts` bot e ricerca
  - `room.ts` stanze multiplayer; `protocol.ts` messaggi app/server
  - `accounts.ts`, `elo.ts`, `championships.ts`, `records.ts`, `stats.ts`, `push.ts`
  - `cosmetics.ts` tavoli e dorsi, con gli obiettivi per sbloccarli; `skill.ts` li misura (solo classificate)
- `app/src/`: React + Vite
  - `components/Table.tsx` tavolo di gioco, usato sia contro i bot sia online
  - `components/` anche `Card`, `RoundSummary`, `Chat`, `Notifications`
  - `screens/` una schermata per file; `App.tsx` menu e navigazione
  - `game/useLocalGame.ts` partita contro i bot; `game/useRemoteGame.ts` multiplayer
  - `game/push.ts`, `vibration.ts`, `useBubbles.ts` notifiche, vibrazione, fumetti chat
  - `game/appearance.ts`, `unlocks.ts`, `quickPhrases.ts` personalizzazione (schermata `Customize`)
  - `styles.css` tutto il CSS, diviso in sezioni con commenti
- `worker/src/index.ts`: versione online (Cloudflare, Durable Objects)
- `server/src/index.ts`: server per PC e sviluppo, stessa logica di `room.ts`
- `legacy-cpp/`: vecchio codice non mantenuto, da ignorare

## Comandi (dalla radice)

- `npm run dev` app con ricarica automatica; `npm run server` server su :3000
- `npm run build` controllo dei tipi e build dell'app
- `npm test` test del motore; `npm test -w app` test dell'app
- `npm run typecheck -w server` (oppure `-w worker`)
- `npm run deploy` compila e pubblica online: solo se richiesto
- I test `Multiplayer` e `Ranked` dell'app sono saltati senza un server attivo:
  da `app/`, `MP_URL=http://127.0.0.1:3000 npx vitest run src/Multiplayer.test.tsx`

## Da sapere

- Una modifica al comportamento del server va fatta in `engine/` quando
  possibile; altrimenti va riportata sia in `server/` sia in `worker/`.
- Il formato di `records.ts` deve restare compatibile con le partite già salvate.
- Tavolo: le posizioni (`LAYOUTS` in `Table.tsx`) dipendono dalle misure CSS in
  `.table` (`--seat-w`, `--card-w`...). Se cambi le une, ricontrolla le altre
  da 3 a 6 giocatori, anche su schermi larghi 360 px.
- I test dell'app usano classi CSS come selettori (`.seat-turn`, `.me`, `.hand`,
  `.declare-btn`, `.declare-bar`, `.turn-msg`): se le rinomini, aggiornali.
