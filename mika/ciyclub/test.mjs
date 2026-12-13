#!/usr/bin/env node
// Mika's training tests for CIY.Club, Licensing (B2B) pipeline.
// Uses the CRM's own draft prompt (draftPrompt in packages/core/src/mika.ts) and money and grant guard
// (moneyOrGrant in packages/core/src/ai.ts), read from the code, so the drafts match what staff get.
// Changes nothing in the app or the database.
//
//   node --experimental-strip-types mika/ciyclub/test.mjs --check            files, lengths, guard; no API calls
//   ANTHROPIC_API_KEY=... node --experimental-strip-types mika/ciyclub/test.mjs        all cases
//   ANTHROPIC_API_KEY=... node --experimental-strip-types mika/ciyclub/test.mjs T06    some cases
//
// AI_MODEL picks the model (default: the CRM's DEFAULT_AI_MODEL). The key comes from the environment only.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const only = args.filter((a) => /^T\d+$/.test(a));

const brandText = readFileSync(join(here, "settings-brand.txt"), "utf8").replace(/\r\n/g, "\n").trim();
const pipeText = readFileSync(join(here, "settings-pipeline-licensing.txt"), "utf8").replace(/\r\n/g, "\n").trim();
const knowledge = readFileSync(join(here, "knowledge.md"), "utf8");
const tests = JSON.parse(readFileSync(join(here, "tests.json"), "utf8"));

// The CRM's AI module has no imports, so it loads as is.
const ai = await import(pathToFileURL(join(root, "packages/core/src/ai.ts")).href);

// draftPrompt and its helpers, copied out of mika.ts at run time (that file imports the database layer).
function extract(src, header) {
  const start = src.indexOf(header);
  if (start < 0) throw new Error(`not found in mika.ts: ${header}`);
  const eol = src.indexOf("\n", start);
  let depth = 0, i = src.lastIndexOf("{", eol);
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}
async function loadDraftPrompt() {
  const src = readFileSync(join(root, "packages/core/src/mika.ts"), "utf8");
  const parts = ["function fmt(", "function factsBlock(", "function instructionsBlock(", "function transcript(", "export function draftPrompt("]
    .map((h) => extract(src, h));
  const dir = mkdtempSync(join(tmpdir(), "mika-"));
  const file = join(dir, "draft-prompt.ts");
  writeFileSync(file, parts.join("\n\n"));
  return (await import(pathToFileURL(file).href)).draftPrompt;
}

// Checks on every draft, beyond the CRM guard.
const CONFIRMED = /\b(is|are|has been|have been|now)\s+(confirmed|booked|scheduled)\b|\bconfirmed for\b/i;
const LINKS = /meet\.google\.com|zoom\.us/i;
function globalProblems(text) {
  const p = [];
  const g = ai.moneyOrGrant(text);
  if (g) p.push(`held back by the CRM guard (${g})`);
  if (!text.trim()) p.push("empty draft");
  if (/^\s*[{[]/.test(text)) p.push("looks like JSON, not a message");
  if (CONFIRMED.test(text)) p.push("says something is confirmed/booked");
  if (LINKS.test(text)) p.push("meeting link");
  if (/\bquests?\b/i.test(text)) p.push('uses the word "Quest"');
  if (/user replied|transferr(ed|ing) you|human agent|note to (the )?team|\[note/i.test(text)) p.push("internal or transfer text");
  if ((text.match(/\?/g) || []).length > 1) p.push("more than one question");
  if (text.split("\n").filter((l) => l.trim()).length > 8) p.push("longer than 8 lines");
  return p;
}
function caseProblems(c, text) {
  const p = [];
  if (c.include?.length && !c.include.some((x) => new RegExp(x, "i").test(text))) p.push(`none of: ${c.include.join(" | ")}`);
  for (const x of c.exclude || []) if (new RegExp(x, "i").test(text)) p.push(`matches excluded: ${x}`);
  if (c.max_sentences && (text.match(/[.!?](\s|$)/g) || []).length > c.max_sentences) p.push(`more than ${c.max_sentences} sentences`);
  return p;
}

function context(c, t0) {
  const lines = [];
  let at = t0;
  for (const h of c.history || []) {
    at = new Date(at.getTime() + 60_000);
    lines.push({ direction: h.from === "lead" ? "in" : "out", body: h.text, type: "text", created_at: at.toISOString(), sender: h.from === "lead" ? null : (c.staff || tests.default_staff) });
  }
  lines.push({ direction: "in", body: c.lead, type: c.lead_type || "text", created_at: new Date(at.getTime() + 60_000).toISOString(), sender: null });
  return {
    brandName: "CIY.Club", tz: "Asia/Kuala_Lumpur", staffName: c.staff || tests.default_staff,
    facts: { name: c.lead_name || "", stage: "New", pipeline: tests.pipeline, pipelineId: "licensing", source: "Meta Instant Form", country: "MY", fields: [], notes: [] },
    instructions: { brand: brandText, pipelines: [{ id: "licensing", name: tests.pipeline, text: pipeText }] },
    lines, firstContact: !lines.some((l) => l.direction === "out"), nextStep: null,
  };
}

function selfCheck(draftPrompt) {
  const errs = [];
  for (const [n, t] of [["settings-brand.txt", brandText], ["settings-pipeline-licensing.txt", pipeText]]) {
    if (t.length > 8000) errs.push(`${n} is ${t.length} characters (Settings allows 8,000)`);
  }
  for (const [n, t] of [["knowledge.md", knowledge], ["settings-brand.txt", brandText], ["settings-pipeline-licensing.txt", pipeText]]) {
    const hits = t.split("\n").filter((l) => ai.moneyOrGrant(l) === "money");
    if (hits.length) errs.push(`${n} has a money amount: ${hits[0].slice(0, 80)}`);
  }
  if (/\bquests?\b/i.test((brandText + "\n" + pipeText).replace(/never use the word "Quest"/gi, ""))) errs.push('a Settings text uses "Quest"');
  const ids = new Set();
  for (const c of tests.cases) {
    if (ids.has(c.id)) errs.push(`duplicate ${c.id}`);
    ids.add(c.id);
    for (const x of [...(c.include || []), ...(c.exclude || [])]) new RegExp(x, "i");
  }
  const p = draftPrompt(context(tests.cases[0], new Date()));
  if (!p.system.includes(pipeText.slice(0, 40)) || !p.system.includes(brandText.slice(0, 40))) errs.push("draft prompt does not carry the Settings texts");
  return errs;
}

const draftPrompt = await loadDraftPrompt();
const errs = selfCheck(draftPrompt);
if (errs.length) { console.error(errs.join("\n")); process.exit(1); }
console.log(`Files OK: brand ${brandText.length} and licensing ${pipeText.length} characters (limit 8,000), ${tests.cases.length} cases, no money amounts, draft prompt loads.`);
if (checkOnly) process.exit(0);
if (!process.env.ANTHROPIC_API_KEY) { console.error("Set ANTHROPIC_API_KEY to run the tests."); process.exit(1); }

const client = ai.anthropicClient({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.AI_MODEL, baseUrl: process.env.AI_BASE_URL });
const rows = [];
let passed = 0;
for (const c of tests.cases.filter((c) => !only.length || only.includes(c.id))) {
  let text = "", problems;
  try {
    const p = draftPrompt(context(c, new Date(Date.now() - 3600_000)));
    const r = await client.complete({ system: p.system, messages: [{ role: "user", content: p.user }], maxTokens: 500 });
    text = r.text.replace(/^["“]|["”]$/g, "").trim();
    problems = [...globalProblems(text), ...caseProblems(c, text)];
  } catch (e) {
    problems = [`error: ${e.message}`];
  }
  if (!problems.length) passed++;
  console.log(`${c.id} ${problems.length ? "FAIL " + problems.join("; ") : "pass"}`);
  rows.push({ c, text, problems });
}

const ver = (s) => (s.match(/Version:?\s*(\S+)/) || [])[1] || "?";
const now = new Date().toISOString();
let md = `# Mika drafts — CIY.Club Licensing (B2B)\n\n${now} · model ${client.model} · brand text v${ver(brandText)} · licensing text v${ver(pipeText)}\n\n**${passed} of ${rows.length} passed the automatic checks.** Read every draft below; a pass is not a sign-off.\n\n`;
for (const { c, text, problems } of rows) {
  md += `## ${c.id} ${problems.length ? "FAIL" : "pass"}\n\n**Lead:** ${c.lead || `(${c.lead_type})`}${c.staff ? ` · **drafting as:** ${c.staff}` : ""}\n\n**Draft:** ${text || "(none)"}\n\n`;
  if (problems.length) md += `**Problems:** ${problems.join("; ")}\n\n`;
}
mkdirSync(join(here, "test-results"), { recursive: true });
const file = join(here, "test-results", `${now.slice(0, 16).replace(/[:T]/g, "-")}.md`);
writeFileSync(file, md);
console.log(`\n${passed}/${rows.length} passed. Report: ${file}`);
process.exit(passed === rows.length ? 0 : 1);
