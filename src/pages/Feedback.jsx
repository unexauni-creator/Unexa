import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import Icon from "../components/Icon.jsx";
import "../styles/feedback.css";

// Team-only page: what students told the Unexa assistant about the app (table public.feedback).
// Only admins can read it (agent/sql/012_feedback.sql); everyone else gets a polite note.
const SENTIMENTS = { positive: "Positive", mixed: "Mixed", neutral: "Neutral", negative: "Negative" };

function toCsv(rows) {
  const cols = ["created_at", "about", "sentiment", "rating", "summary", "quote"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export default function Feedback() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [about, setAbout] = useState(null);
  const [sentiment, setSentiment] = useState(null);

  useEffect(() => {
    supabase.from("feedback").select("*").order("created_at", { ascending: false }).limit(1000).then(({ data, error: e }) => {
      if (e) setError(/relation|does not exist/i.test(e.message) ? "missing" : e.message);
      else setRows(data ?? []);
    });
  }, []);

  const stats = useMemo(() => {
    if (!rows) return null;
    const rated = rows.filter((r) => r.rating);
    const byAbout = Object.entries(rows.reduce((m, r) => ({ ...m, [r.about ?? "other"]: (m[r.about ?? "other"] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
    return {
      total: rows.length,
      avg: rated.length ? (rated.reduce((a, r) => a + r.rating, 0) / rated.length).toFixed(1) : null,
      positive: rows.length ? Math.round((rows.filter((r) => r.sentiment === "positive").length / rows.length) * 100) : 0,
      negative: rows.filter((r) => r.sentiment === "negative").length,
      byAbout,
    };
  }, [rows]);

  const shown = (rows ?? []).filter((r) => (!about || (r.about ?? "other") === about) && (!sentiment || r.sentiment === sentiment));

  function download() {
    const blob = new Blob([toCsv(shown)], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `unexa-feedback-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="fb-page">
      <header className="fb-header">
        <div>
          <h1 className="fb-title">Feedback</h1>
          <p className="fb-desc">What students told the Unexa assistant about the app. Only the team can see this page.</p>
        </div>
        {rows?.length > 0 && <button type="button" className="fb-export" onClick={download}>Download CSV</button>}
      </header>

      {error === "missing" && <div className="fb-note">The feedback table isn't set up yet. Run agent/sql/012_feedback.sql in Supabase → SQL Editor.</div>}
      {error && error !== "missing" && <div className="fb-note">Couldn't load feedback: {error}</div>}
      {!error && rows === null && <div className="fb-note">Loading feedback…</div>}
      {!error && rows?.length === 0 && <div className="fb-note">No feedback yet. When students tell the assistant what they think of Unexa, it shows up here. If you expected to see some, check that your account is in the admins table.</div>}

      {stats && rows.length > 0 && (
        <>
          <div className="fb-stats">
            <div><strong>{stats.total}</strong><span>responses</span></div>
            <div><strong>{stats.avg ?? "—"}</strong><span>average rating (1–5)</span></div>
            <div><strong>{stats.positive}%</strong><span>positive</span></div>
            <div><strong>{stats.negative}</strong><span>negative</span></div>
          </div>

          <div className="fb-filters">
            <button type="button" className={!about ? "is-on" : ""} onClick={() => setAbout(null)}>All areas</button>
            {stats.byAbout.map(([a, n]) => (
              <button key={a} type="button" className={about === a ? "is-on" : ""} onClick={() => setAbout(about === a ? null : a)}>{a}<em>{n}</em></button>
            ))}
            <span className="fb-gap" />
            {Object.entries(SENTIMENTS).map(([k, label]) => (
              <button key={k} type="button" className={`fb-sent ${sentiment === k ? "is-on" : ""}`} onClick={() => setSentiment(sentiment === k ? null : k)}><i className={`is-${k}`} />{label}</button>
            ))}
          </div>

          <ul className="fb-list">
            {shown.map((r) => (
              <li key={r.id} className="fb-item">
                <div className="fb-meta">
                  <i className={`fb-dot is-${r.sentiment ?? "neutral"}`} title={SENTIMENTS[r.sentiment] ?? ""} />
                  <span className="fb-about">{r.about ?? "other"}</span>
                  {r.rating && <span className="fb-rating">{Array.from({ length: 5 }, (_, i) => <Icon key={i} name="star" size={18} className={i < r.rating ? "is-on" : ""} />)}</span>}
                  <span className="fb-date">{new Date(r.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                {r.summary && <p className="fb-summary">{r.summary}</p>}
                {r.quote && <blockquote className="fb-quote">“{r.quote}”</blockquote>}
              </li>
            ))}
            {shown.length === 0 && <li className="fb-note">Nothing matches these filters.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
