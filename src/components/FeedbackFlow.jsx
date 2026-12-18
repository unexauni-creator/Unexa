import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import Icon from "./Icon.jsx";

// MVP feedback: the mascot asks a few short questions, one at a time, like a chat. No AI needed.
// Answers go to public.feedback (agent/sql/012_feedback.sql) and show up on the team's Feedback page.
const USES = ["Find schools", "Compare programmes", "Plan my applications", "Community", "Just looking around"];
const STEPS = [
  { id: "rating", ask: "Hi! We're building Unexa and your opinion shapes it. How would you rate Unexa so far?" },
  { id: "use", ask: "What do you mostly use Unexa for?" },
  { id: "good", ask: "What works well for you?", placeholder: "e.g. the programme pages, the roadmap…" },
  { id: "bad", ask: "What's missing, confusing or annoying?", placeholder: "Anything: a bug, a missing school, a feature idea…" },
  { id: "more", ask: "Anything else you'd like to tell us?", placeholder: "Optional" },
];
const sentimentOf = (r) => (r >= 4 ? "positive" : r === 3 ? "mixed" : r ? "negative" : "neutral");

export default function FeedbackFlow({ onDone }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null); // null | "saved" | error text
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); inputRef.current?.focus(); }, [step, status]);

  function answer(id, value) {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    setDraft("");
    if (step + 1 < STEPS.length) setStep(step + 1);
    else save(next);
  }

  async function save(a) {
    setSaving(true);
    setStep(STEPS.length);
    const { data: { user } } = await supabase.auth.getUser();
    const text = [a.good && `Works well: ${a.good}`, a.bad && `Missing or confusing: ${a.bad}`, a.more && `Also: ${a.more}`].filter(Boolean).join("\n");
    const { error } = await supabase.from("feedback").insert({
      user_id: user?.id ?? null,
      source: "feedback-form",
      about: "overall",
      sentiment: sentimentOf(a.rating),
      rating: a.rating ?? null,
      summary: `Uses Unexa for: ${a.use || "—"}`,
      quote: text || null,
    });
    setSaving(false);
    setStatus(error ? "Sorry, your feedback couldn't be saved. Please try again later." : "saved");
    if (!error) onDone?.();
  }

  function restart() { setStep(0); setAnswers({}); setStatus(null); setDraft(""); }

  const current = STEPS[step];
  const shown = (s, i) => {
    const a = answers[s.id];
    if (a == null) return null;
    if (s.id === "rating") return `${"★".repeat(a)}${"☆".repeat(5 - a)}`;
    return a === "" ? "Skipped" : a;
  };

  return (
    <>
      <div className="as-list" ref={listRef}>
        {STEPS.slice(0, Math.min(step + 1, STEPS.length)).map((s, i) => (
          <div key={s.id} className="as-turn">
            <div className="as-msg is-assistant"><div className="as-bubble">{s.ask}</div></div>
            {shown(s, i) != null && <div className="as-msg is-user"><div className="as-bubble">{shown(s, i)}</div></div>}
          </div>
        ))}
        {status === "saved" && (
          <div className="as-msg is-assistant">
            <div className="as-bubble">Thank you! Every answer goes straight to the Unexa team. If you think of something else later, I'm always here in the corner.</div>
            <button type="button" className="as-again" onClick={restart}>Share more feedback</button>
          </div>
        )}
        {status && status !== "saved" && (
          <div className="as-msg is-assistant is-error">
            <div className="as-bubble">{status}</div>
            <button type="button" className="as-again" onClick={() => { setStatus(null); save(answers); }}>Try again</button>
          </div>
        )}
        {saving && <div className="as-msg is-assistant"><div className="as-bubble as-typing"><i /><i /><i /></div></div>}
      </div>

      {current && !status && (
        <div className="as-input as-input-col">
          {current.id === "rating" && (
            <div className="as-stars" role="radiogroup" aria-label="Rate Unexa from 1 to 5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={false} aria-label={`${n} of 5`} onClick={() => answer("rating", n)}>
                  <Icon name="star" size={34} />
                  <span>{["Bad", "Meh", "OK", "Good", "Love it"][n - 1]}</span>
                </button>
              ))}
            </div>
          )}
          {current.id === "use" && (
            <div className="as-chips">
              {USES.map((u) => <button key={u} type="button" onClick={() => answer("use", u)}>{u}</button>)}
            </div>
          )}
          {current.id !== "rating" && (
            <form className="as-input-row" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) answer(current.id, draft.trim()); }}>
              <textarea
                ref={inputRef}
                rows={2}
                value={draft}
                placeholder={current.id === "use" ? "Or write your own…" : current.placeholder}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (draft.trim()) answer(current.id, draft.trim()); } }}
              />
              <button type="submit" className="as-send" disabled={!draft.trim()} aria-label="Send"><Icon name="apply" size={26} /></button>
            </form>
          )}
          {(current.id === "good" || current.id === "more") && <button type="button" className="as-skip" onClick={() => answer(current.id, "")}>Skip</button>}
        </div>
      )}
    </>
  );
}
