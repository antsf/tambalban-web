import { describe, expect, it } from "vitest";
import { isDialablePhoneValue, normalizeIndonesianWhatsapp } from "./contact";

// UX-04: link values come from stored data only. The builder accepts Indonesian
// +62/62/08 forms with ordinary separators and rejects letters, unsupported
// prefixes, and values without a subscriber number. Stored text is never
// mutated: builders return href strings, callers keep rendering the raw value.
describe("normalizeIndonesianWhatsapp", () => {
  it("returns null for null, empty, and whitespace-only values", () => {
    expect(normalizeIndonesianWhatsapp(null)).toBeNull();
    expect(normalizeIndonesianWhatsapp(undefined)).toBeNull();
    expect(normalizeIndonesianWhatsapp("")).toBeNull();
    expect(normalizeIndonesianWhatsapp("   ")).toBeNull();
  });

  it("returns null for placeholders and values containing letters", () => {
    expect(normalizeIndonesianWhatsapp("Nomor WhatsApp")).toBeNull();
    expect(normalizeIndonesianWhatsapp("phone: 081234")).toBeNull();
    expect(normalizeIndonesianWhatsapp("08123-4A56")).toBeNull();
    expect(normalizeIndonesianWhatsapp("<script>alert(1)</script>")).toBeNull();
  });

  it("returns null for unsupported prefixes and values without a subscriber number", () => {
    expect(normalizeIndonesianWhatsapp("+60123456789")).toBeNull();
    expect(normalizeIndonesianWhatsapp("0215550998")).toBeNull();
    expect(normalizeIndonesianWhatsapp("+6221555")).toBeNull();
    expect(normalizeIndonesianWhatsapp("0062812345")).toBeNull();
    expect(normalizeIndonesianWhatsapp("+628")).toBeNull();
    expect(normalizeIndonesianWhatsapp("0812345")).toBeNull();
  });

  it("normalizes stored +62, 62, and 08 forms into the wa.me digit form", () => {
    expect(normalizeIndonesianWhatsapp("+62 812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("62 812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("081234567890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("+6281234567890")).toBe("6281234567890");
  });

  it("accepts ordinary separators and parenthesis grouping used on business cards", () => {
    expect(normalizeIndonesianWhatsapp("0812 3456 7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("0812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("(+62) 812-3456-7890")).toBe("6281234567890");
    expect(normalizeIndonesianWhatsapp("0812.3456.7890")).toBe("6281234567890");
  });

  it("caps implausible stored lengths so hrefs stay bounded", () => {
    expect(normalizeIndonesianWhatsapp("+62 812 3456 7890 1234 567")).toBeNull();
  });
});

describe("isDialablePhoneValue", () => {
  it("accepts tel: href values with a real subscriber number", () => {
    expect(isDialablePhoneValue("081234567890")).toBe(true);
    expect(isDialablePhoneValue("+62 21-555 0998")).toBe(true);
    expect(isDialablePhoneValue("(021) 555-0998")).toBe(true);
  });

  it("rejects missing, placeholder, lettered, and too-short values", () => {
    expect(isDialablePhoneValue(null)).toBe(false);
    expect(isDialablePhoneValue(undefined)).toBe(false);
    expect(isDialablePhoneValue("")).toBe(false);
    expect(isDialablePhoneValue("   ")).toBe(false);
    expect(isDialablePhoneValue("Telepon: 0812")).toBe(false);
    expect(isDialablePhoneValue("12")).toBe(false);
  });
});
