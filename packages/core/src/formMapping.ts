// Turning whatever a website form sends into an IncomingLead. Wix sends nested JSON with labels,
// Hostinger and plain HTML forms send flat key/values; people label fields in English or Malay.
// Nothing is dropped: anything not recognised is kept as an extra field under its own name.

export interface MappedForm {
  name: string | null; phone: string | null; email: string | null; countryCode: string | null;
  fields: Record<string, string>;
}

/** lower-case words joined by underscores: "WhatsApp No." -> "whatsapp_no" */
export function fieldKey(label: string): string {
  return label.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}

const NAME = /^(full_?name|name|your_?name|nama(_penuh)?|first_?name|contact_?name|parent_?name|nama_ibu_?bapa)$/;
const FIRST = /^(first_?name|given_?name)$/;
const LAST = /^(last_?name|surname|family_?name)$/;
const PHONE = /^(phone|phone_?number|mobile|mobile_?number|whatsapp|whatsapp_?(no|number)|contact_?(no|number)|tel|telephone|no_?(tel|telefon|phone)|telefon|nombor_?telefon)$/;
const DIAL = /^(country_?code|dial_?code|calling_?code|phone_?country_?code|kod_?negara)$/;
const EMAIL = /^(e_?mail|email_?address|your_?email|alamat_?emel|emel)$/;
const COUNTRY = /^(country|negara|country_?of_?residence)$/;

const COUNTRY_NAMES: Record<string, string> = {
  malaysia: "MY", singapore: "SG", indonesia: "ID", thailand: "TH", vietnam: "VN", "viet nam": "VN", laos: "LA",
  myanmar: "MM", cambodia: "KH", philippines: "PH", "timor-leste": "TL", "timor leste": "TL", "east timor": "TL",
  australia: "AU", "south africa": "ZA", "saudi arabia": "SA", india: "IN",
};

function countryCodeOf(v: string): string | null {
  const t = v.trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return COUNTRY_NAMES[t.toLowerCase()] ?? null;
}

/** Flattens Wix-style payloads ({data:{submissions:[{label,value}]}} or {data:{field:{label,value}}}) and plain objects. */
export function flattenForm(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (label: string, value: unknown) => {
    if (value === null || value === undefined) return;
    const v = Array.isArray(value) ? value.map(String).join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value);
    const k = fieldKey(label);
    if (k && v.trim() !== "" && out[k] === undefined) out[k] = v.trim();
  };
  const walk = (node: unknown, depth: number) => {
    if (depth > 4 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === "object" && "label" in item && "value" in item) put(String((item as { label: unknown }).label), (item as { value: unknown }).value);
        else walk(item, depth + 1);
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (v && typeof v === "object" && !Array.isArray(v) && "value" in v && ("label" in v || "title" in v)) {
        put(String((v as { label?: unknown; title?: unknown }).label ?? (v as { title?: unknown }).title), (v as { value: unknown }).value);
      } else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== "object")) {
        put(k, v);                       // e.g. ticked checkboxes: ["Robotics", "Coding"]
      } else if (v && typeof v === "object") {
        walk(v, depth + 1);
      } else {
        put(k, v);
      }
    }
  };
  walk(body, 0);
  // Wix wrappers and form metadata that are not the person's answers.
  for (const k of ["form_name", "formname", "submission_id", "submissionid", "form_id", "formid", "instance_id", "site_id", "contact_id", "submission_time", "created_date", "_id"]) delete out[k];
  return out;
}

const NAME_LOOSE = /name|nama/;
const NAME_NOT = /child|kid|student|anak|company|business|organi[sz]ation|school|sekolah|user|form|file|centre|center|first|last|sur|syarikat/;
const PHONE_LOOSE = /phone|mobile|whatsapp|handphone|contact_?no|contact_?number|^tel|telefon/;
const EMAIL_LOOSE = /email|emel/;
const NOISE = /^(id|_id|submission_?id|form_?id|form_?name|contact_?id|instance_?id|site_?id|created_?date|submission_?time|consent|agree.*|utm_.*|fbclid|gclid)$/;
const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Picks name, phone, email and country from flattened answers (exact labels first, then looser ones); the rest become fields. */
export function mapForm(flat: Record<string, string>): MappedForm {
  const used = new Set<string>();
  const take = (k: string | undefined) => { if (k === undefined) return null; used.add(k); return flat[k] ?? null; };
  const keys = Object.keys(flat);
  const find = (exact: RegExp, loose?: RegExp, not?: RegExp) =>
    take(keys.find((k) => !used.has(k) && exact.test(k)) ?? (loose ? keys.find((k) => !used.has(k) && loose.test(k) && !(not && not.test(k))) : undefined));

  const first = find(FIRST);
  const last = find(LAST);
  const dial = find(DIAL);
  let phone = find(PHONE, PHONE_LOOSE);
  const email = find(EMAIL, EMAIL_LOOSE);
  let name = find(NAME, NAME_LOOSE, NAME_NOT);
  if (!name && (first || last)) name = [first, last].filter(Boolean).join(" ");
  const countryKey = keys.find((k) => !used.has(k) && COUNTRY.test(k) && countryCodeOf(flat[k]!));
  const countryCode = countryKey ? countryCodeOf(flat[countryKey]!) : null;   // kept as a field too

  // A separate country code field ("+60") is joined to a local number ("12-345 6789").
  if (phone && dial && !phone.trim().startsWith("+") && !phone.replace(/\D/g, "").startsWith(dial.replace(/\D/g, ""))) {
    phone = `+${dial.replace(/\D/g, "")}${phone.replace(/\D/g, "").replace(/^0/, "")}`;
  }
  const fields: Record<string, string> = {};
  for (const k of keys) {
    const v = flat[k]!;
    if (used.has(k) || NOISE.test(k) || UUIDISH.test(v) || v === "false") continue;
    fields[k] = v;
  }
  return { name: name || null, phone, email, countryCode, fields };
}
