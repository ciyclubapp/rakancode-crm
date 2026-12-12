import { describe, it, expect } from "vitest";
import { flattenForm, mapForm, fieldKey } from "../src";

describe("form mapping", () => {
  it("reads a Wix automation payload with labels", () => {
    const wix = { data: { formName: "Licensing", submissions: [
      { label: "Full Name", value: "Aisyah Ali" }, { label: "WhatsApp No.", value: "012-345 6789" },
      { label: "Email", value: "aisyah@example.com" }, { label: "Preferred City or State", value: "Penang" },
      { label: "Investment Level", value: "RM 100k" },
    ], submissionId: "abc" } };
    const m = mapForm(flattenForm(wix));
    expect(m).toEqual({ name: "Aisyah Ali", phone: "012-345 6789", email: "aisyah@example.com", countryCode: null,
      fields: { preferred_city_or_state: "Penang", investment_level: "RM 100k" } });
  });

  it("reads a plain form in Malay with first and last name and a separate country code", () => {
    const m = mapForm(flattenForm({ first_name: "Ravi", last_name: "Kumar", kod_negara: "+65", "Nombor Telefon": "9123 4567", negara: "Singapore", mesej: "Hi" }));
    expect(m.name).toBe("Ravi Kumar");
    expect(m.phone).toBe("+6591234567");
    expect(m.countryCode).toBe("SG");
    expect(m.fields).toEqual({ negara: "Singapore", mesej: "Hi" });
  });

  it("keeps unknown answers and joins lists", () => {
    const m = mapForm(flattenForm({ name: "A", email: "a@b.co", interests: ["Robotics", "Coding"] }));
    expect(m.fields).toEqual({ interests: "Robotics, Coding" });
  });

  it("makes field keys from labels", () => {
    expect(fieldKey("WhatsApp No.")).toBe("whatsapp_no");
    expect(fieldKey("  Child's Age ")).toBe("child_s_age");
  });
});
