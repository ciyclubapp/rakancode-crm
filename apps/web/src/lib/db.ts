// One small connection client per request, shared by sign-in and the rest of the app
// (Hyperdrive pools the real connections to Neon).
import { cache } from "react";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { fromPostgres, type Database } from "@rakancode/core";
import { databaseUrl } from "./env";

// idle_timeout closes a request's connections a few seconds after its last query; without it every
// request left its connections open until the database refused new ones (found 13 Dec 2026).
export const sqlClient = cache(() =>
  postgres(databaseUrl(), { max: Number(process.env.PG_MAX ?? 5), fetch_types: false, prepare: false, idle_timeout: 5, connect_timeout: 10 }));

export const database = cache((): Database => fromPostgres(sqlClient()));

export const drizzleDb = cache(() => drizzle(sqlClient()));
