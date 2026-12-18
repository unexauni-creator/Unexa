// Заповнює фото (cover_image_url) університетам, у яких його ще немає,
// беручи головне фото з їхнього офіційного сайту. Наявні фото не перезаписує.
//
// npm run photos -- --dry-run     лише показати, що знайдено, без запису в базу
// npm run photos                  записати знайдені фото
// npm run photos -- --fix-broken  також замінити фото, посилання на які не відкриваються
//                                 (обкладинки шкіл і, разом з --programs, фото програм)
// npm run photos -- --programs    дати кожній програмі СВОЄ фото (щоб картки однієї школи різнились)
import { parseArgs } from "node:util";
import { getSupabase } from "./db.js";
import { findCoverImage } from "./photo.js";
import { assignProgramImages } from "./programImages.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const rejected = (() => {
  try { return new Set(JSON.parse(readFileSync("out/rejected-images.json", "utf8"))); } catch { return new Set(); }
})();

const { values: args } = parseArgs({ options: { "dry-run": { type: "boolean", default: false }, "fix-broken": { type: "boolean", default: false }, programs: { type: "boolean", default: false } } });
const supabase = getSupabase();

const { data, error } = await supabase.from("universities").select("id, name, website_url, cover_image_url");
if (error) throw new Error(error.message);

// Чи відкривається наявне фото (бите посилання = те саме, що фото немає)
async function loads(url) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
    await r.body?.cancel();
    return r.ok && (r.headers.get("content-type") ?? "").startsWith("image/");
  } catch {
    return false;
  }
}

const missing = [];
for (const u of data.filter((x) => x.website_url)) {
  if (!u.cover_image_url) missing.push(u);
  else if (args["fix-broken"] && !(await loads(u.cover_image_url))) {
    console.log(`⚠ бите фото: ${u.name}`);
    missing.push(u);
  }
}
console.log(`Без фото або з битим фото: ${missing.length} з ${data.length}${args["dry-run"] ? " (dry-run: без запису)" : ""}\n`);

let filled = 0;
for (const u of missing) {
  const found = await findCoverImage(u.website_url).catch(() => null);
  const cover = found && !rejected.has(found) ? found : null; // never put back a photo the audit rejected
  if (!cover) {
    console.log(`– ${u.name}: фото не знайдено (лишиться заглушка)`);
    continue;
  }
  console.log(`✓ ${u.name}\n   ${cover}`);
  if (!args["dry-run"]) {
    const { error: e } = await supabase.from("universities").update({ cover_image_url: cover }).eq("id", u.id);
    if (e) console.log(`   ✗ ${e.message}`);
    else filled++;
  }
}
if (!args["dry-run"]) console.log(`\nДодано фото університетам: ${filled}.`);

if (args.programs && args["fix-broken"]) {
  // programme photos whose link doesn't open: clear them, so the programme gets a new photo below,
  // and remember them as rejected so the same link is never picked again
  const { data: specs, error: e3 } = await supabase.from("specialties").select("id, name, image_url").not("image_url", "is", null);
  if (e3) throw new Error(e3.message);
  const bad = [];
  for (const s of specs) if (!(await loads(s.image_url))) bad.push(s);
  console.log(`\nБиті фото програм: ${bad.length}`);
  for (const s of bad) {
    console.log(`   ⚠ ${s.name}`);
    rejected.add(s.image_url);
    if (!args["dry-run"]) {
      const { error: e } = await supabase.from("specialties").update({ image_url: null }).eq("id", s.id);
      if (e) console.log(`   ✗ ${e.message}`);
    }
  }
  if (bad.length && !args["dry-run"]) {
    mkdirSync("out", { recursive: true });
    writeFileSync("out/rejected-images.json", JSON.stringify([...rejected], null, 2));
  }
}

if (args.programs) {
  // свіжі дані, бо вище обкладинки могли змінитися
  const { data: unis, error: e2 } = await supabase.from("universities").select("id, name, website_url, cover_image_url");
  if (e2) throw new Error(e2.message);
  let total = 0;
  for (const uni of unis) {
    console.log(`\n▶ ${uni.name}`);
    total += await assignProgramImages(supabase, uni, { dryRun: args["dry-run"] });
  }
  console.log(`\nПрограм із власним фото${args["dry-run"] ? " (буде)" : ""}: ${total}.`);
}
