// Mika's AI client for this deployment, or null while no key has been entered (Mika's buttons then say so).
import { anthropicClient, type AiClient } from "@rakancode/core";
import { appEnv } from "./env";

export function mikaAi(): AiClient | null {
  const e = appEnv();
  if (!e.ANTHROPIC_API_KEY) return null;
  return anthropicClient({ apiKey: e.ANTHROPIC_API_KEY, model: e.AI_MODEL, baseUrl: e.AI_BASE_URL });
}

/** Mika's features this person's brand has (by package), and whether this server can reach the AI. */
export function mikaStatus(packageFeatures: string[]): { replies: boolean; insights: boolean; ready: boolean } {
  return { replies: packageFeatures.includes("ai_replies"), insights: packageFeatures.includes("insights"), ready: !!appEnv().ANTHROPIC_API_KEY };
}

export const MIKA_NOT_READY = "Mika isn't switched on on this server yet (the AI key hasn't been added).";
