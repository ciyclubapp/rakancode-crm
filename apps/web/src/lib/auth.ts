// Sign-in for brands that use Rakancode sign-in: email and password, and Google when configured.
// Brands using hub sign-in (CIY.Club) get their hub as an OpenID Connect provider in a later step.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { authUser, authSession, authAccount, authVerification } from "@rakancode/db/schema";
import { drizzleDb } from "./db";
import { appEnv } from "./env";
import { sendMail } from "./mail";
import { resetPasswordEmail } from "./emails";
import { emailBrandForHost, requestOrigin, RAKANCODE_EMAIL } from "./emailBrand";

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
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      resetPasswordTokenExpiresIn: 60 * 60,          // 1 hour; one use
      revokeSessionsOnPasswordReset: true,             // other signed-in devices are signed out
      sendResetPassword: async ({ user, url }) => {
        // The email and its link use the address the reset was asked on (e.g. crm.ciyclub.app), so a
        // partner's people never see another address or name.
        let link = url, brand = RAKANCODE_EMAIL;
        try {
          brand = await emailBrandForHost();
          const origin = await requestOrigin();
          const trusted = [env.APP_URL, ...(env.TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim())];
          if (origin && trusted.includes(origin)) { const u = new URL(url); link = origin + u.pathname + u.search; }
        } catch { /* outside a request: keep the defaults */ }
        const e = resetPasswordEmail(brand, user.name, link);
        await sendMail({ to: user.email, toName: user.name, subject: e.subject, html: e.html, text: e.text, category: "password_reset", fromName: brand.fromName });
      },
    },
    socialProviders: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {},
    advanced: { database: { generateId: "uuid" } },
    plugins: [nextCookies()],
  });
}
