import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabaseClient";
import { mapSpecialty } from "../lib/mapSpecialty.js";
import Mascot from "./Mascot.jsx";
import Icon from "./Icon.jsx";
import UniImage from "./UniImage.jsx";
import FeedbackFlow from "./FeedbackFlow.jsx";
import "../styles/assistant.css";

// The Unexa assistant: our mascot in the corner opens a chat on the right. Answers come from
// /api/chat (server/assistant.js), which reads only Unexa's own data from the schools' official sites.
const NAME = "Unexa assistant";
// MVP: the mascot collects feedback from real users. Switch to "chat" when the Gemini key is on the server.
const MODE = "feedback";
const FEEDBACK_KEY = "unexa_feedback_state"; // "given" | "dismissed": the invite bubble is shown only once
const readFeedbackState = () => { try { return localStorage.getItem(FEEDBACK_KEY); } catch { return null; } };
const writeFeedbackState = (v) => { try { localStorage.setItem(FEEDBACK_KEY, v); } catch { /* private mode */ } };
const STARTERS = [
  "Which programmes fit my answers?",
  "Free tuition schools in Germany",
  "What should I do this week?",
  "What do I need for a portfolio?",
  "I want to share feedback about Unexa",
];
const STORE = "unexa_assistant_chat";

export default function Assistant({ onOpenProgramme }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(() => { try { return JSON.parse(sessionStorage.getItem(STORE)) ?? []; } catch { return []; } });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [cards, setCards] = useState({}); // programme id → mapped programme
  const listRef = useRef(null);
  const [invite, setInvite] = useState(false);
  // after a minute in the app, the mascot invites the student to give feedback (once)
  useEffect(() => {
    if (MODE !== "feedback" || readFeedbackState()) return;
    const t = setTimeout(() => setInvite(true), 45000);
    return () => clearTimeout(t);
  }, []);
  const inputRef = useRef(null);

  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30))); } catch { /* private mode */ } }, [messages]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [messages, busy, open]);
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  // programme cards for the ids the assistant named
  useEffect(() => {
    const want = [...new Set(messages.flatMap((m) => m.programmes ?? []))].filter((id) => !cards[id]);
    if (!want.length) return;
    supabase.from("specialties").select("*, universities(*)").in("id", want).then(({ data }) => {
      if (data?.length) setCards((c) => ({ ...c, ...Object.fromEntries(data.map((r) => [String(r.id), mapSpecialty(r)])) }));
    });
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(text) {
    const q = text.trim();
    if (!q || busy) return;
    const next = [...messages, { role: "user", content: q }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token ?? ""}` },
        body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })) }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "The assistant couldn't answer just now. Try again in a minute.");
      setMessages((m) => [...m, { role: "assistant", content: out.reply, programmes: out.programmes ?? [] }]);
      setPulse((p) => p + 1);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {invite && !open && (
        <div className="as-invite" role="status">
          <button type="button" className="as-invite-text" onClick={() => { setInvite(false); setOpen(true); }}>Got a minute? Tell us what you think of Unexa</button>
          <button type="button" className="as-invite-close" aria-label="Not now" onClick={() => { setInvite(false); writeFeedbackState("dismissed"); }}><Icon name="cross" size={18} /></button>
        </div>
      )}
      <button type="button" className={`as-fab ${open ? "is-hidden" : ""}`} onClick={() => { setInvite(false); setOpen(true); }} aria-label={MODE === "feedback" ? "Give feedback about Unexa" : `Ask the ${NAME}`}>
        <Mascot size={58} pulse={pulse} />
      </button>

      {open && createPortal(
        <div className="filter-backdrop as-backdrop" onClick={() => setOpen(false)}>
          <aside className="filter-panel as-panel" role="dialog" aria-modal="true" aria-label={NAME} onClick={(e) => e.stopPropagation()}>
            <header className="as-head">
              <Mascot size={64} mood={busy ? "thinking" : "idle"} pulse={pulse} />
              <div className="as-head-text">
                <div className="as-title">{MODE === "feedback" ? "Help us improve Unexa" : NAME}</div>
                <div className="as-sub">{MODE === "feedback" ? "1 minute · 5 quick questions" : "Answers from the schools' official websites"}</div>
              </div>
              <div className="as-head-actions">
                {MODE === "chat" && messages.length > 0 && <button type="button" className="as-link" onClick={() => setMessages([])}>New chat</button>}
                <button type="button" className="filter-close-btn" onClick={() => setOpen(false)} aria-label="Close"><Icon name="cross" size={22} /></button>
              </div>
            </header>

            {MODE === "feedback" ? <FeedbackFlow onDone={() => writeFeedbackState("given")} /> : (<>
            <div className="as-list" ref={listRef}>
              {messages.length === 0 && (
                <div className="as-empty">
                  <p>Hi! Ask me about schools, programmes, deadlines, costs or your plan.</p>
                  <div className="as-starters">
                    {STARTERS.map((s) => <button key={s} type="button" onClick={() => send(s)}>{s}</button>)}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`as-msg is-${m.role} ${m.error ? "is-error" : ""}`}>
                  <div className="as-bubble">{m.content}</div>
                  {m.programmes?.length > 0 && (
                    <div className="as-cards">
                      {m.programmes.map((id) => cards[id] && (
                        <button key={id} type="button" className="as-card" onClick={() => { setOpen(false); onOpenProgramme?.(cards[id]); }}>
                          <UniImage src={cards[id].image} name={cards[id].name} className="as-card-img" />
                          <span><b>{cards[id].program}</b><small>{cards[id].name}</small></span>
                          <Icon name="chevron-right" size={22} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {busy && <div className="as-msg is-assistant"><div className="as-bubble as-typing"><i /><i /><i /></div></div>}
            </div>

            <form className="as-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                placeholder="Ask anything about studying abroad…"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(draft); } }}
              />
              <button type="submit" className="as-send" disabled={!draft.trim() || busy} aria-label="Send"><Icon name="apply" size={26} /></button>
            </form>
            </>)}
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}
