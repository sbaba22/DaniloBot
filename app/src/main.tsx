import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyFelt } from './game/appearance';
import { getDeck, preloadDeck } from './game/deck';
import './styles.css';

// Le carte del mazzo scelto si scaricano subito, così funzionano anche offline.
preloadDeck(getDeck());
applyFelt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
