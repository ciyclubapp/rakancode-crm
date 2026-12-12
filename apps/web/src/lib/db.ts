// One small connection client per request, shared by sign-in and the rest of the app
// (Hyperdrive pools the real connections to Neon).
import { cache } from "react";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { fromPostgres, type Database } from "@rakancode/core";
import { databaseUrl } from "./env";

export const sqlClient = cache(() =>
  postgres(databaseUrl(), { max: Number(process.env.PG_MAX ?? 5), fetch_types: false, prepare: false }));

export const database = cache((): Database => fromPostgres(sqlClient()));

export const drizzleDb = cache(() => drizzle(sqlClient()));
