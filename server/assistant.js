// The Unexa assistant: answers a student's questions about schools and programmes using ONLY Unexa's own
// data (collected from official websites by the agent), plus the student's own answers, saves and plan.
// It also collects the students' feedback about Unexa for the team (table public.feedback).
// Runs on the server (api/chat.js on Vercel, the Vite dev middleware locally): the Gemini key never
// reaches the browser. Database reads go through Supabase with the student's own login, so the same
// row-level security applies as in the app.
import { GoogleGenAI, ApiError } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { mapSpecialty } from "../src/lib/mapSpecialty.js";
import { yearlyTuitionEur } from "../src/lib/compareScore.js";
import { nextDeadline, fmt } from "../src/lib/roadmap.js";

export const ASSISTANT_NAME = "Unexa assistant"; // rename the character here
// tried in order: the free tier is sometimes busy (503) or at its limit (429)
const MODELS = (process.env.GEMINI_MODEL || "gemini-3.6-flash,gemini-3.5-flash,gemini-flash-lite-latest").split(",").map((m) => m.trim()).filter(Boolean);
const DAILY_LIMIT = 30; // messages per student per day
const MAX_TURNS = 6; // tool rounds per answer

const SYSTEM = `You are ${ASSISTANT_NAME}, the friendly guide inside Unexa, an app that helps students choose a creative school abroad (art, design, architecture, film).
Answer questions about schools and programmes, requirements, deadlines, costs, scholarships, housing and the student's own plan.
Rules:
- Use only facts from your tools. They come from the schools' official websites. If a fact is missing, say the school doesn't publish it and suggest its website. Never invent schools, programmes, numbers or dates, and never answer from general knowledge about universities.
- If a tool returns an error, say briefly that you couldn't check Unexa's data right now and ask the student to try again; don't guess.
- Search before you recommend. When you mention programmes, use the names your tools returned.
- Be short and warm: a few sentences or a short list. No headings. Use the student's language (English by default, Ukrainian if they write Ukrainian).
- When your answer is about specific programmes, end with one line exactly like: [[programmes: ID1, ID2]] using the ids from the tools (at most 4). The app turns it into cards.
- You can't save programmes or change the plan yourself; tell the student where to do it in the app (bookmark on the card, Dashboard to compare, Roadmap for tasks).
Feedback for the Unexa team:
- Once per chat, after you have helped (around your second or third reply), ask one short, friendly question about Unexa itself: what is useful, what is missing or confusing. Don't ask again if you already asked in this chat or the student is busy with something urgent.
- Whenever the student shares an opinion, a problem, a bug, an idea or a wish about Unexa (not about a school), call save_feedback once with a short summary and their own words, then thank them in one sentence. Ask for a 1-5 rating only if it feels natural.
- If the student opens the chat to give feedback, ask 2-3 short questions one at a time (what they use Unexa for, what works, what to improve), then save it.`;

const TOOLS = [
  {
    name: "search_programmes",
    description: "Search Unexa's programmes. All filters are optional; combine them. Returns up to 8 programmes with id, school, place, degree, language, yearly tuition in euros and the next application deadline.",
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Words to match in the programme, school, city or description, e.g. 'illustration', 'Berlin', 'film'" },
        country: { type: "string", description: "Country name in English, e.g. 'Germany'" },
        max_tuition_eur: { type: "number", description: "Highest yearly tuition in euros; 0 means free only" },
        language: { type: "string", description: "Teaching language, e.g. 'English'" },
        degree: { type: "string", description: "'Bachelor' or 'Master'" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_programme",
    description: "Everything Unexa knows about one programme: requirements, documents, deadlines, tuition, scholarships, subjects, academic calendar, exams, internship, teachers, housing.",
    input_schema: { type: "object", properties: { id: { type: "string", description: "Programme id from search_programmes or the student's saves" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "save_feedback",
    description: "Save the student's feedback about Unexa (the app itself, not a school) for the Unexa team.",
    input_schema: {
      type: "object",
      properties: {
        about: { type: "string", enum: ["overall", "search", "programme info", "roadmap", "dashboard", "community", "assistant", "design", "bug", "idea", "other"], description: "What part of Unexa it is about" },
        sentiment: { type: "string", enum: ["positive", "negative", "mixed", "neutral"] },
        rating: { type: "number", description: "1-5 if the student gave one" },
        summary: { type: "string", description: "One sentence in English: what the student said" },
        quote: { type: "string", description: "The student's own words, as written" },
      },
      required: ["about", "sentiment", "summary", "quote"],
      additionalProperties: false,
    },
  },
  {
    name: "get_my_plan",
    description: "The student's own data: onboarding answers (fields, countries, level, start, languages, budget, priorities), saved programmes, and the next roadmap tasks.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const words = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function brief(p, today) {
  const eur = yearlyTuitionEur(p);
  const dl = nextDeadline(p, null, today);
  return {
    id: String(p.id), programme: p.program, school: p.name, place: p.desc, degree: p.degree ?? null, language: p.language ?? null,
    tuition_eur_per_year: eur, tuition_as_stated: p.tuition ?? null,
    next_deadline: dl ? `${fmt(dl.date)}${dl.expected ? " (based on last year's date)" : ""}` : null,
  };
}

function full(p) {
  const d = p.programDetails;
  const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)));
  return compact({
    id: String(p.id), programme: p.program, school: p.name, place: p.desc, website: p.website, degree: p.degree,
    description: p.description, duration: p.duration, tuition: p.tuition, tuition_eur_per_year: yearlyTuitionEur(p),
    intake: p.intake, application_deadline: p.applicationDeadline, submission_period: p.submissionPeriod, application_fee: p.applicationFee,
    language: p.language, min_language_level: p.minLanguageLevel, min_grade: p.minCGPA, study_mode: p.studyMode, class_size: p.classSize,
    documents: compact(p.documents ?? {}), scholarships: p.scholarshipsText,
    subjects: d?.structure?.map((s) => `${s.period}: ${s.modules.join(", ")}`), electives: d?.electives,
    exams: d?.exams, internship: d?.internship, final_project: d?.final_project,
    academic_calendar: d?.calendar ? compact({ year: d.calendar.year, terms: d.calendar.terms, holidays: d.calendar.breaks, exam_periods: d.calendar.exam_periods }) : null,
    teaching: p.faculty?.summary, teachers: p.faculty?.people?.slice(0, 8).map((t) => `${t.name}${t.role ? ` (${t.role})` : ""}`),
    housing: p.housing ? compact({ summary: p.housing.summary, options: p.housing.options?.slice(0, 4).map((o) => [o.name, o.price, o.distance].filter(Boolean).join(" · ")), how_to_apply: p.housing.how_to_apply, city_rent: p.housing.city_rent }) : null,
    checked_on_official_site: p.verifiedAt,
  });
}

export class ChatError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * @param {{ token: string, messages: {role: "user"|"assistant", content: string}[] }} input
 * @param {{ supabaseUrl: string, supabaseKey: string }} env
 * @returns {Promise<{ reply: string, programmes: string[], left: number }>}
 */
export async function chat({ token, messages }, { supabaseUrl, supabaseKey }) {
  if (!token) throw new ChatError(401, "Sign in to use the assistant.");
  const supabase = createClient(supabaseUrl, supabaseKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: { user } = {}, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) throw new ChatError(401, "Sign in to use the assistant.");

  // daily limit (agent/sql/011_assistant_usage.sql); if the table is missing, the limit is skipped
  const day = new Date().toISOString().slice(0, 10);
  const { data: usage, error: usageError } = await supabase.from("assistant_usage").select("count").eq("user_id", user.id).eq("day", day).maybeSingle();
  const used = usageError ? 0 : usage?.count ?? 0;
  if (used >= DAILY_LIMIT) throw new ChatError(429, `You've reached today's ${DAILY_LIMIT} messages. The assistant will be back tomorrow.`);

  const out = await answer({ supabase, user, messages });
  if (!usageError) await supabase.from("assistant_usage").upsert({ user_id: user.id, day, count: used + 1 }, { onConflict: "user_id,day" });
  return { ...out, left: Math.max(0, DAILY_LIMIT - used - 1) };
}

/** One answer for a signed-in student. `supabase` reads with the student's rights. */
export async function answer({ supabase, user, messages }) {
  const history = (messages ?? []).filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!history.length || history[history.length - 1].role !== "user") throw new ChatError(400, "Write a message first.");
  while (history[0]?.role !== "user") history.shift();

  // the catalogue, loaded once per answer (a few hundred rows)
  let catalogue = null;
  const loadCatalogue = async () => {
    if (catalogue) return catalogue;
    const { data, error } = await supabase.from("specialties").select("*, universities(*)");
    if (error) throw new Error(error.message);
    catalogue = data.map(mapSpecialty);
    return catalogue;
  };
  const today = new Date();

  async function runTool(name, input) {
    if (name === "search_programmes") {
      const all = await loadCatalogue();
      const terms = words(input.text).split(/\s+/).filter((w) => w.length > 2);
      const fits = all.filter((p) => {
        if (input.country && words(p.country) !== words(input.country)) return false;
        if (input.language && !words(p.language).includes(words(input.language))) return false;
        if (input.degree && !words(`${p.degree} ${p.program}`).includes(words(input.degree).slice(0, 4))) return false;
        if (input.max_tuition_eur != null) { const eur = yearlyTuitionEur(p); if (eur == null || eur > input.max_tuition_eur) return false; }
        return true;
      });
      // rank by how many of the words match; the programme name counts most, then the school
      const scored = fits.map((p) => {
        if (!terms.length) return { p, score: 1 };
        const prog = words(p.program), school = words(`${p.name} ${p.desc}`), about = words(p.curriculumSummary);
        const score = terms.reduce((a, t) => a + (prog.includes(t) ? 3 : school.includes(t) ? 2 : about.includes(t) ? 1 : 0), 0);
        return { p, score };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
      const hits = scored.map((x) => x.p);
      return { total: hits.length, programmes: hits.slice(0, 8).map((p) => brief(p, today)) };
    }
    if (name === "get_programme") {
      const p = (await loadCatalogue()).find((x) => String(x.id) === String(input.id));
      return p ? full(p) : { error: "No programme with this id." };
    }
    if (name === "get_my_plan") {
      const [{ data: profile }, { data: saved }] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
        supabase.from("saved_universities").select("specialty_id").eq("user_id", user.id),
      ]);
      const all = await loadCatalogue();
      const savedProgs = (saved ?? []).map((s) => all.find((p) => String(p.id) === String(s.specialty_id))).filter(Boolean);
      const tasks = (profile?.roadmap_progress?.tasks ?? []).filter((t) => t.status !== "done").sort((a, b) => String(a.date ?? "9").localeCompare(String(b.date ?? "9"))).slice(0, 6);
      return {
        answers: profile ? { study: profile.study_fields, countries: profile.countries, level: profile.study_level, start: profile.start_year, languages: profile.languages, formats: profile.formats, budget: profile.budget, priorities: profile.priorities } : null,
        saved_programmes: savedProgs.map((p) => brief(p, today)),
        next_tasks: tasks.map((t) => ({ task: t.title, date: t.date ?? null, stage: t.stage })),
      };
    }
    if (name === "save_feedback") {
      const rating = Number(input.rating);
      const { error } = await supabase.from("feedback").insert({
        user_id: user.id, source: "assistant", about: input.about, sentiment: input.sentiment,
        rating: rating >= 1 && rating <= 5 ? Math.round(rating) : null,
        summary: String(input.summary ?? "").slice(0, 500), quote: String(input.quote ?? "").slice(0, 2000),
      });
      return error ? { error: "Feedback could not be saved." } : { saved: true };
    }
    return { error: `Unknown tool ${name}` };
  }

  // Gemini function calling: the model asks for tools, we run them and send the results back
  if (!process.env.GEMINI_API_KEY) throw new ChatError(503, "The assistant isn't set up yet: GEMINI_API_KEY is missing on the server.");
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const config = {
    systemInstruction: `${SYSTEM}\nToday is ${today.toDateString()}.`,
    tools: [{ functionDeclarations: TOOLS.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.input_schema })) }],
    temperature: 0.4,
    maxOutputTokens: 2048,
  };
  const contents = history.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));

  async function generate(extra = {}) {
    let lastError;
    for (const model of MODELS) {
      try { return await ai.models.generateContent({ model, contents, config: { ...config, ...extra, abortSignal: AbortSignal.timeout(25000) } }); }
      catch (e) {
        lastError = e;
        // a slow model (timeout) is skipped like a busy one
        const timedOut = e?.name === "TimeoutError" || e?.name === "AbortError" || /abort|timed? ?out/i.test(String(e?.message));
        if (!timedOut && !(e instanceof ApiError && (e.status === 404 || e.status === 429 || e.status >= 500))) throw e;
      }
    }
    if (lastError instanceof ApiError && lastError.status === 429) throw new ChatError(503, "The assistant has reached today's free limit. Try again later.");
    throw new ChatError(503, "The assistant is busy right now. Try again in a minute.");
  }

  let response;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    response = await generate();
    const calls = response.functionCalls ?? [];
    if (!calls.length) break;
    // the model's turn goes back unchanged (it carries the model's thought signatures)
    contents.push(response.candidates?.[0]?.content ?? { role: "model", parts: calls.map((c) => ({ functionCall: c })) });
    const parts = await Promise.all(calls.map(async (c) => {
      let out;
      try { out = await runTool(c.name, c.args ?? {}); } catch (e) { out = { error: e.message }; }
      if (process.env.ASSISTANT_DEBUG) console.log("tool", c.name, JSON.stringify(c.args), "→", JSON.stringify(out).slice(0, 300));
      return { functionResponse: { id: c.id, name: c.name, response: { result: out } } };
    }));
    contents.push({ role: "user", parts });
  }
  // out of tool rounds while the model still wants tools: ask for a final answer from what it has
  if (response?.functionCalls?.length) response = await generate({ toolConfig: { functionCallingConfig: { mode: "NONE" } } });

  let text = (response?.text ?? "").trim();
  if (!text) text = "Sorry, I can't help with that one. Try asking about a school, a programme, a deadline or your plan.";
  const tag = text.match(/\[\[programmes:\s*([^\]]*)\]\]/i);
  const programmes = tag ? tag[1].split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4) : [];
  const reply = text.replace(/\[\[programmes:[^\]]*\]\]/gi, "").trim();

  return { reply, programmes };
}
