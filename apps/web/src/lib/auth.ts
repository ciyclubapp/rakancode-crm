// Sign-in for brands that use Rakancode sign-in: email and password, and Google when configured.
// Brands using hub sign-in (CIY.Club) get their hub as an OpenID Connect provider in a later step.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { authUser, authSession, authAccount, authVerification } from "@rakancode/db/schema";
import { drizzleDb } from "./db";
import { appEnv } from "./env";

export function auth() {
  const env = appEnv();
  return betterAuth({
    baseURL: env.APP_URL,
    // Every address this deployment answers on (one per brand domain, plus the workers.dev backup).
    trustedOrigins: [env.APP_URL, ...(env.TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean)],
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzleDb(), {
      provider: "pg",
      schema: { user: authUser, session: authSession, account: authAccount, verification: authVerification },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    socialProviders: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {},
    advanced: { database: { generateId: "uuid" } },
    plugins: [nextCookies()],
  });
}
