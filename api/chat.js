// Vercel serverless function: POST /api/chat  { messages: [{role, content}] }, header Authorization: Bearer <supabase access token>
// Needs GEMINI_API_KEY in the Vercel project's environment variables (never in the frontend).
import { chat, ChatError } from "../server/assistant.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {};
    const out = await chat({ token, messages: body.messages }, {
      supabaseUrl: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
      supabaseKey: process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY,
    });
    res.status(200).json(out);
  } catch (e) {
    const status = e instanceof ChatError ? e.status : 500;
    if (status === 500) console.error("assistant:", e);
    // the reason goes to the function log (Vercel → Logs) and, briefly, to the chat, so problems are easy to find
    res.status(status).json({ error: status === 500 ? `The assistant couldn't answer just now (${String(e?.message ?? e).slice(0, 120)}). Try again in a minute.` : e.message });
  }
}
