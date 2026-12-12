# 0001 Stack: Next.js on Cloudflare, PostgreSQL on Neon

Date: 12 Dec 2026 · Agreed by Linggam, Naqib and Rudy

The CIY.Club leads system (Workers + Hono + D1) is replaced by a rebuild as Rakancode CRM, a white-label product.

- Next.js full stack in TypeScript, hosted on Cloudflare Workers through OpenNext.
- PostgreSQL on Neon, reached through Hyperdrive. Neon branches give a staging copy of the database.
- Code on GitHub (ciyclubapp/rakancode-crm). Any engineer (Naqib, Rudy, Praveen) or Linggam reviews pull requests and handles live issues.
- The WhatsApp agent runs serverless, not on a VPS: official Meta Cloud API, plus QR sessions in Cloudflare Containers with automatic restart.
