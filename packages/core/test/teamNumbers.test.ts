import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { makeDb, closeDbs } from "./db";
import {
  withBrand, withPlatform, createBrand, loadAccess, addPipeline, addLinkedNumber, recordInbound, runAutopilot, setAutopilot, setChatMika, changePackage,
  type Database, type AiClient, type AutopilotSend,
} from "../src";

let db: Database;
let brand: Awaited<ReturnType<typeof createBrand>>;
let number: string;
const TEAM = "60123000111";
afterAll(closeDbs);

const owner = async () => (await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => loadAccess(tx, brand.brandId, brand.ownerId, new Date().toISOString().slice(0, 10))))!;
const ai: AiClient = { model: "fake-model", async complete() { return { text: JSON.stringify({ reply: "Hello! How can I help?" }), model: "fake-model", inputTokens: 1, outputTokens: 1 }; } };
const send = (async () => `wamid.team.out${Date.now()}`) as AutopilotSend;
let n = 0;
const message = (from: string) => withBrand(db, { brandId: brand.brandId }, (tx) =>
  recordInbound(tx, brand.brandId, number, { waMessageId: `wamid.team.in${n++}`, from, profileName: "Someone", at: new Date(), type: "text", body: "Hi" } as never));
const answer = (m: { conversationId: string; messageId: string }) => runAutopilot(db, ai, send, { brandId: brand.brandId, conversationId: m.conversationId, messageId: m.messageId });

beforeAll(async () => {
  db = await makeDb();
  brand = await createBrand(db, { owner: { email: "owner@team.test", name: "Owner" }, brand: { name: "Team Co", slug: "team-co", headCountry: { code: "MY", name: "Malaysia", callingCode: "60" } } });
  const masterId = crypto.randomUUID();
  await withBrand(db, { userId: masterId }, async (tx) => {
    await tx.query("SELECT set_config('app.platform', 'master', true)");
    await tx.query("INSERT INTO users (id, email, name, platform_role) VALUES ($1, 'admin@team.test', 'Admin', 'master')", [masterId]);
  });
  await changePackage(db, masterId, brand.brandId, "global", "Team numbers test");
  await withBrand(db, { brandId: brand.brandId }, (tx) => addPipeline(tx, brand.brandId, "ciyclub_b2b", { type: "system", id: "test" }));
  number = await addLinkedNumber(db, masterId, brand.brandId, { displayName: "B2B", phone: "+60 10-810 6870", pipelineKey: "b2b" }, "Test number");
  await withPlatform(db, { masterId, brandId: brand.brandId, mode: "write", reason: "tests" }, (tx) => tx.query("UPDATE channel_accounts SET link_state = 'connected' WHERE id = $1", [number]));
  await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE memberships SET mobile = $2 WHERE brand_id = $1 AND is_owner", [brand.brandId, TEAM]));
  const a = await owner();
  await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setAutopilot(tx, a, number, true));
}, 180_000);

describe("messages from the team's own numbers", () => {
  it("create no lead and get no answer, unless the chat is set to Attend", async () => {
    const first = await message(TEAM);
    expect(first.leadId).toBeNull();
    expect((await answer(first)).status).toBe("skipped");

    const stranger = await message("60129998877");
    expect(stranger.leadId).not.toBeNull();
    expect((await answer(stranger)).status).toBe("sent");
  });

  it("answers a team member's test chat that already has a lead and is set to Attend", async () => {
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE memberships SET mobile = NULL WHERE brand_id = $1 AND is_owner", [brand.brandId]));
    const test = await message("60123000222");
    await withBrand(db, { brandId: brand.brandId }, (tx) => tx.query("UPDATE memberships SET mobile = '60123000222' WHERE brand_id = $1 AND is_owner", [brand.brandId]));
    expect((await answer(test)).status).toBe("skipped");
    const a = await owner();
    await withBrand(db, { brandId: brand.brandId, userId: brand.ownerId }, (tx) => setChatMika(tx, a, ["MY"], test.conversationId, "on", 3));
    expect((await answer(test)).status).toBe("sent");
  });
});
