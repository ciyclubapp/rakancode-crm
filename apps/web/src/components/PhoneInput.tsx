// Mobile number with its country code, sent as two fields: <name>_code (digits) and <name> (as typed).
import { COUNTRIES } from "@/lib/countries";

export function PhoneInput({ name, label, defaultCode = "60", defaultNumber = "", required = true }: {
  name: string; label: string; defaultCode?: string; defaultNumber?: string; required?: boolean;
}) {
  const codes = [...new Map(COUNTRIES.map((c) => [c.callingCode, c])).values()];
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <legend style={{ padding: 0, marginBottom: 6 }}>{label}</legend>
      <div style={{ display: "flex", gap: 6 }}>
        <select name={`${name}_code`} defaultValue={defaultCode} aria-label="Country code" style={{ flex: "0 0 auto", minHeight: 44, padding: "0 8px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }}>
          {codes.map((c) => <option key={c.callingCode} value={c.callingCode}>{c.code} +{c.callingCode}</option>)}
        </select>
        <input name={name} type="tel" inputMode="tel" autoComplete="tel-national" defaultValue={defaultNumber} required={required}
          placeholder="12-345 6789" aria-label={label}
          style={{ flex: 1, minWidth: 0, minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "var(--panel)", color: "var(--text)" }} />
      </div>
    </fieldset>
  );
}

/** Splits stored digits (60123456789) into a code from the list and the rest, for editing. */
export function splitPhone(digits: string | null | undefined): { code: string; number: string } {
  if (!digits) return { code: "60", number: "" };
  const codes = [...new Set(COUNTRIES.map((c) => c.callingCode))].sort((a, b) => b.length - a.length);
  const code = codes.find((c) => digits.startsWith(c)) ?? "60";
  return { code, number: digits.slice(code.length) };
}
