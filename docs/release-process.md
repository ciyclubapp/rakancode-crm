# Release process

1. Pull request with code, docs and `CHANGELOG.md`; CI green; one review by an engineer or Linggam.
2. Merge to `main`; run new migrations on the Neon `staging` branch; deploy staging.
3. Staging checklist: sign up a new brand; sign in and out; Light/Warm/Dark and collapsed menu; phone width shows the bottom tab bar; a second brand cannot see the first brand's data; `pnpm db:migrate` reported no row-level security warning.
4. Live: run migrations on the `live` branch, deploy live, repeat the sign-in check. Live data changes only through this process.
