import { FormEvent, useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LENGTH, ChatMessage } from '@danilobot/engine';
import { loadPhrases } from '../game/quickPhrases';

const PREVIEW_MS = 4000;

/** Chat della stanza: tasto con i non letti, anteprima dell'ultimo messaggio e pannello dal basso. */
export function Chat({
  messages,
  onSend,
  showPreview = true,
}: {
  messages: ChatMessage[];
  onSend: (text: string) => boolean;
  /** false quando i messaggi compaiono già come fumetti al tavolo. */
  showPreview?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [phrases] = useState(loadPhrases);
  const last = messages.at(-1);
  // I messaggi arrivati prima di entrare contano come già letti.
  const [seen, setSeen] = useState(last?.id ?? 0);
  const [preview, setPreview] = useState<ChatMessage | null>(null);
  const announced = useRef(last?.id ?? 0);
  const listRef = useRef<HTMLUListElement>(null);
  const keyboard = useKeyboardHeight();
  const unread = messages.filter((m) => m.id > seen && !m.mine).length;

  useEffect(() => {
    if (open) {
      setSeen(last?.id ?? 0);
      setPreview(null);
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    } else if (last && last.id > announced.current && !last.mine) {
      setPreview(last);
    }
    announced.current = last?.id ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id, open]);

  useEffect(() => {
    if (!preview) return;
    const id = setTimeout(() => setPreview(null), PREVIEW_MS);
    return () => clearTimeout(id);
  }, [preview]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() && onSend(text)) setText('');
  };

  return (
    <>
      <button
        type="button"
        className="chat-btn"
        aria-label={unread > 0 ? `Chat, ${unread} da leggere` : 'Chat'}
        onClick={() => setOpen(!open)}
      >
        💬
        {unread > 0 && <span className="chat-unread">{unread}</span>}
      </button>

      {preview && !open && showPreview && (
        <button type="button" className="chat-preview" onClick={() => setOpen(true)}>
          <strong>{preview.name}</strong> {preview.text}
        </button>
      )}

      {open && (
        <div className="chat-backdrop" style={{ bottom: keyboard }} onClick={() => setOpen(false)}>
          <div
            className="chat-panel"
            role="dialog"
            aria-label="Chat della stanza"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
          >
            <div className="chat-head">
              <strong>Chat</strong>
              <button type="button" className="link" onClick={() => setOpen(false)}>
                Chiudi
              </button>
            </div>
            <ul className="chat-list" ref={listRef} aria-live="polite">
              {messages.length === 0 && <li className="muted">Ancora nessun messaggio.</li>}
              {messages.map((m) => (
                <li key={m.id} className={m.mine ? 'mine' : ''}>
                  {!m.mine && <small className="muted">{m.name}</small>}
                  <span>{m.text}</span>
                </li>
              ))}
            </ul>
            <div className="chips chat-quick">
              {phrases.map((p) => (
                <button key={p} type="button" onClick={() => onSend(p) && setOpen(false)}>
                  {p}
                </button>
              ))}
            </div>
            <form className="row" onSubmit={submit}>
              <input
                className="text-input"
                value={text}
                maxLength={CHAT_MAX_LENGTH}
                placeholder="Scrivi…"
                aria-label="Messaggio"
                enterKeyHint="send"
                onChange={(e) => setText(e.target.value)}
              />
              <button type="submit" className="primary" disabled={!text.trim()}>
                Invia
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

/** Spazio coperto dalla tastiera del telefono, per tenerci sopra il pannello. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setHeight(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return height;
}
