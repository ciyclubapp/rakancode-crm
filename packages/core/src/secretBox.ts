// Locks small secrets (Meta business tokens, two-step PINs) before they are stored: AES-256-GCM with a key
// from a Worker secret (WHATSAPP_TOKEN_KEY, entered by a person). Stored as "v1.<iv>.<ciphertext>" (base64url).
// Works the same in Workers and Node (Web Crypto).
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export class SecretBoxError extends Error {}

async function keyFrom(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 32) throw new SecretBoxError("WHATSAPP_TOKEN_KEY is missing or shorter than 32 characters.");
  // Any long random text works: it is hashed to a 256-bit key.
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(secret: string, plain: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(context) }, await keyFrom(secret), enc.encode(plain)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

/** context must match the one used to seal (e.g. "waba:<id>"), so a sealed value can't be moved to another row. */
export async function open(secret: string, sealed: string, context: string): Promise<string> {
  const [v, iv, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !ct) throw new SecretBoxError("Unknown sealed value.");
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(context) }, await keyFrom(secret), unb64(ct));
    return dec.decode(pt);
  } catch {
    throw new SecretBoxError("Couldn't unlock a stored token (was WHATSAPP_TOKEN_KEY changed?).");
  }
}
