// Mika's connection to the AI model. Every AI call in the app goes through an AiClient, so the provider
// can be swapped by configuration. The default is Anthropic's Messages API, called with fetch (it runs
// the same on Cloudflare Workers and in Node). The key is a secret entered by a person
// (ANTHROPIC_API_KEY); AI_BASE_URL can point at a gateway (e.g. Cloudflare AI Gateway) in front of it.

export interface AiMessage { role: "user" | "assistant"; content: string }
export interface AiRequest { system: string; messages: AiMessage[]; maxTokens?: number }
export interface AiResult { text: string; model: string; inputTokens: number; outputTokens: number }
export interface AiClient { readonly model: string; complete(r: AiRequest): Promise<AiResult> }

export class AiError extends Error {}

export const DEFAULT_AI_MODEL = "claude-sonnet-5-5";

export function anthropicClient(o: { apiKey: string; model?: string; baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number }): AiClient {
  const model = o.model || DEFAULT_AI_MODEL;
  const base = (o.baseUrl || "https://api.anthropic.com").replace(/\/+$/, "");
  const doFetch = o.fetch ?? fetch;
  return {
    model,
    async complete(r: AiRequest): Promise<AiResult> {
      const body = JSON.stringify({ model, max_tokens: r.maxTokens ?? 800, system: r.system, messages: r.messages });
      let last = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        let res: Response;
        try {
          res = await doFetch(`${base}/v1/messages`, {
            method: "POST",
            headers: { "x-api-key": o.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body,
            signal: AbortSignal.timeout(o.timeoutMs ?? 45_000),
          });
        } catch (e) {
          last = e instanceof Error ? e.message : String(e);
          continue;
        }
        if (res.ok) {
          const j = await res.json() as { model?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
          const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
          return { text, model: j.model ?? model, inputTokens: j.usage?.input_tokens ?? 0, outputTokens: j.usage?.output_tokens ?? 0 };
        }
        last = `${res.status} ${(await res.text()).slice(0, 200)}`;
        // Busy or overloaded: one more try. Anything else (bad key, bad request) won't get better.
        if (![429, 500, 502, 503, 504, 529].includes(res.status)) break;
        await new Promise((ok) => setTimeout(ok, 1200));
      }
      throw new AiError(`Mika couldn't reach the AI service (${last}).`);
    },
  };
}

// ---------------------------------------------------------------- the money and grant guard
// Mika never quotes prices or grants: prices and quotations are always sent by a person. Any text Mika
// writes for a lead passes through here first; if it names an amount of money or a grant, it is held back.
const CURRENCY = String.raw`(?:RM|MYR|USD|US\$|SGD|S\$|AUD|A\$|NZD|NZ\$|HKD|HK\$|IDR|Rp|THB|฿|PHP|₱|MMK|Ks|VND|₫|INR|₹|EUR|€|GBP|£|JPY|CNY|RMB|¥|\$)`;
const AMOUNT_AFTER_CURRENCY = new RegExp(String.raw`(?<![A-Za-z])${CURRENCY}\s?\d`, "i");
const CURRENCY_AFTER_AMOUNT = /\d[\d,.]*\s?(?:k|mil|million|juta|ribu)?\s?(?:ringgit|dollars?|rupiah|baht|pesos?|kyat|dong|rupees?|euros?|pounds?|sen|cents?|myr|usd|sgd|aud|idr|thb|php|mmk|rm)\b/i;
const DISCOUNT = /\d+(?:[.,]\d+)?\s?%\s?(?:off|discount|diskaun|potongan)/i;
const GRANT = /\b(?:grants?|geran|subsid(?:y|ies|ised|ized)|bantuan kewangan|hrd ?corp claim(?:able)?)\b/i;

/** Why a text may not go to a lead ("money" or "grant"), or null if it is fine. */
export function moneyOrGrant(text: string): "money" | "grant" | null {
  if (AMOUNT_AFTER_CURRENCY.test(text) || CURRENCY_AFTER_AMOUNT.test(text) || DISCOUNT.test(text)) return "money";
  if (GRANT.test(text)) return "grant";
  return null;
}

/** Pulls the first JSON object out of a model's answer (it sometimes wraps it in a code fence). */
export function parseJsonObject<T>(text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)) as T; } catch { return null; }
}
