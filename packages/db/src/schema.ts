// Drizzle table definitions, for typed queries. The SQL files in migrations/ are the source of truth
// (they also hold the row-level security policies); keep the two in step.
import { pgTable, pgSchema, text, uuid, integer, smallint, jsonb, timestamp, boolean, date, bigserial, primaryKey } from "drizzle-orm/pg-core";

export const packages = pgTable("packages", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  features: text("features").array().notNull(),
  limits: jsonb("limits").$type<Record<string, number | string | null>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  platformRole: text("platform_role"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const brandGroups = pgTable("brand_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  ownerUserId: uuid("owner_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const brands = pgTable("brands", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id"),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  packageId: text("package_id").notNull().default("starter"),
  status: text("status").notNull().default("active"),
  signInMode: text("sign_in_mode").notNull().default("rakancode"),
  hubIssuer: text("hub_issuer"),
  staffIdMode: text("staff_id_mode").notNull().default("none"),
  webAddress: text("web_address"),
  headCountry: text("head_country"),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  leadLateHours: smallint("lead_late_hours").notNull().default(3), workStart: smallint("work_start").notNull().default(570), workEnd: smallint("work_end").notNull().default(1050),
  workDays: smallint("work_days").array().notNull().default([1, 2, 3, 4, 5]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const countries = pgTable("countries", {
  brandId: uuid("brand_id").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  callingCode: text("calling_code").notNull(),
  status: text("status").notNull().default("active"),
  languages: text("languages").array().notNull(),
}, (t) => [primaryKey({ columns: [t.brandId, t.code] })]);

export const units = pgTable("units", {
  id: uuid("id").primaryKey().defaultRandom(),
  brandId: uuid("brand_id").notNull(),
  countryCode: text("country_code").notNull(),
  type: text("type").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("open"),
  postcode: text("postcode"),
  town: text("town"),
  state: text("state"),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable("memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  brandId: uuid("brand_id").notNull(),
  userId: uuid("user_id").notNull(),
  staffId: text("staff_id"),
  formerStaffIds: text("former_staff_ids").array().notNull().default([]),
  superAdminId: text("super_admin_id"),
  isOwner: boolean("is_owner").notNull().default(false),
  homeCountry: text("home_country"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roles = pgTable("roles", {
  id: text("id").primaryKey(),
  brandId: uuid("brand_id"),
  name: text("name").notNull(),
  permissions: text("permissions").array().notNull(),
  sensitive: boolean("sensitive").notNull().default(false),
});

export const roleAssignments = pgTable("role_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  brandId: uuid("brand_id").notNull(),
  membershipId: uuid("membership_id").notNull(),
  roleId: text("role_id").notNull(),
  scopeType: text("scope_type").notNull(),
  scopeId: text("scope_id"),
  endsOn: date("ends_on"),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const menuSettings = pgTable("menu_settings", {
  brandId: uuid("brand_id").notNull(),
  level: text("level").notNull(),
  ref: text("ref").notNull(),
  menu: text("menu").notNull(),
  enabled: boolean("enabled").notNull(),
}, (t) => [primaryKey({ columns: [t.brandId, t.level, t.ref, t.menu] })]);

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  brandId: uuid("brand_id").notNull(),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id"),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  field: text("field"),
  oldValue: jsonb("old_value"),
  newValue: jsonb("new_value"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformAccessLog = pgTable("platform_access_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  masterId: uuid("master_id").notNull(),
  brandId: uuid("brand_id").notNull(),
  mode: text("mode").notNull(),
  reason: text("reason").notNull(),
  detail: jsonb("detail"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

// ------------------------------------------------------------------ sign-in (Better Auth), schema "auth"
// ---------- leads (0006) ----------
export const pipelines = pgTable("pipelines", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), key: text("key").notNull(), name: text("name").notNull(),
  position: integer("position").notNull(), active: boolean("active").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  leadOwnerId: uuid("lead_owner_id"),
});
export const stages = pgTable("stages", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), pipelineId: uuid("pipeline_id").notNull(), key: text("key").notNull(),
  name: text("name").notNull(), position: integer("position").notNull(), ownerRole: text("owner_role"),
  requiredFields: text("required_fields").array().notNull(), outcome: text("outcome").notNull(),
});
export const pipelineFields = pgTable("pipeline_fields", {
  brandId: uuid("brand_id").notNull(), pipelineId: uuid("pipeline_id").notNull(), key: text("key").notNull(), label: text("label").notNull(),
  type: text("type").notNull(), choices: text("choices").array().notNull(), sensitive: boolean("sensitive").notNull(), position: integer("position").notNull(),
  aliases: text("aliases").array().notNull(), matchPattern: text("match_pattern"),
}, (t) => [primaryKey({ columns: [t.pipelineId, t.key] })]);
export const leadSources = pgTable("lead_sources", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), key: text("key").notNull(), name: text("name").notNull(), kind: text("kind").notNull(),
  pipelineId: uuid("pipeline_id").notNull(), countryCode: text("country_code"), unitId: uuid("unit_id"), ownerRole: text("owner_role"), site: text("site"),
  linkHash: text("link_hash"), linkHint: text("link_hint"), linkCreatedAt: timestamp("link_created_at", { withTimezone: true }),
  linkCreatedBy: uuid("link_created_by"), active: boolean("active").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  metaPageId: text("meta_page_id"), metaFormId: text("meta_form_id"),
});
// Meta Instant Forms (0034): connected Pages (token sealed) and the leads Meta told us about.
export const metaPages = pgTable("meta_pages", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), pageId: text("page_id").notNull(), name: text("name").notNull(),
  tokenCipher: text("token_cipher"), status: text("status").notNull(), lastError: text("last_error"), connectedBy: uuid("connected_by"),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull(), lastLeadAt: timestamp("last_lead_at", { withTimezone: true }),
});
// Pages Facebook shared, waiting (sealed) for the person to choose which to connect (0036).
export const brandHolidays = pgTable("brand_holidays", { brandId: uuid("brand_id").notNull(), day: date("day").notNull(), name: text("name").notNull() });
export const metaConnectSessions = pgTable("meta_connect_sessions", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), userId: uuid("user_id").notNull(), payloadCipher: text("payload_cipher").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
});
export const metaLeadEvents = pgTable("meta_lead_events", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), pageId: text("page_id").notNull(), formId: text("form_id").notNull(),
  leadgenId: text("leadgen_id").notNull(), adId: text("ad_id"), status: text("status").notNull(), tries: integer("tries").notNull(),
  lastError: text("last_error"), leadId: uuid("lead_id"), receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  nextTryAt: timestamp("next_try_at", { withTimezone: true }).notNull(), doneAt: timestamp("done_at", { withTimezone: true }),
});
export const leads = pgTable("leads", {
  id: uuid("id").primaryKey(), brandId: uuid("brand_id").notNull(), pipelineId: uuid("pipeline_id").notNull(), stageId: uuid("stage_id").notNull(),
  countryCode: text("country_code").notNull(), unitId: uuid("unit_id"), ownerMembershipId: uuid("owner_membership_id"), sourceId: uuid("source_id"),
  name: text("name").notNull(), phone: text("phone"), email: text("email"), fields: jsonb("fields").notNull(), outcome: text("outcome").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull(),
});
export const leadEvents = pgTable("lead_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(), brandId: uuid("brand_id").notNull(), leadId: uuid("lead_id").notNull(), kind: text("kind").notNull(),
  actorType: text("actor_type").notNull(), actorId: text("actor_id"), data: jsonb("data").notNull(), at: timestamp("at", { withTimezone: true }).notNull(),
});

const auth = pgSchema("auth");

export const authUser = auth.table("user", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const authSession = auth.table("session", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const authAccount = auth.table("account", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const authVerification = auth.table("verification", {
  id: uuid("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
