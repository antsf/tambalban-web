// UX-04: contact hrefs are built from stored data only. The wa.me builder
// accepts Indonesian +62/62/08 forms with ordinary separators and rejects
// letters, unsupported prefixes, and values without a subscriber number.
// Stored/display text is never mutated — these functions only produce href
// fragments. No parsing dependency is added and storage stays untouched.

const MIN_SUBSCRIBER_DIGITS = 7;
const MAX_TOTAL_DIGITS = 16;

export function normalizeIndonesianWhatsapp(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[^0-9+\s().-]/.test(trimmed)) return null;
  let digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.startsWith("08")) digits = `62${digits.slice(1)}`;
  if (!digits.startsWith("62")) return null;
  const subscriberDigits = digits.length - 2;
  if (subscriberDigits < MIN_SUBSCRIBER_DIGITS) return null;
  if (digits.length > MAX_TOTAL_DIGITS) return null;
  return digits;
}

export function isDialablePhoneValue(raw: string | null | undefined): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/[^0-9+\s().-]/.test(trimmed)) return false;
  const digits = trimmed.replace(/[^0-9]/g, "");
  return digits.length >= MIN_SUBSCRIBER_DIGITS;
}
