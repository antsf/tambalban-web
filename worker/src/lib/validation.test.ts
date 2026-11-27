import { describe, expect, it } from "vitest";
import {
  submissionSchema,
  loginSchema,
  bboxSchema,
  geocodeSchema,
  adminDataQuerySchema,
  adminUsersQuerySchema,
  adminReviewsQuerySchema,
  adminUserStatusSchema,
  rejectSubmissionSchema,
  profileUpdateSchema,
  isIndonesiaCoordinate,
} from "./validation";

const validSubmission = {
  name: "Tambal Ban Jaya",
  lat: -6.2,
  lon: 106.8,
  city: "Jakarta",
  motorcycle_tyres: true,
};

describe("admin moderation validation", () => {
  it("requires a trimmed, nonempty reason of at most 500 characters", () => {
    expect(rejectSubmissionSchema.parse({ reason: "  duplicate  " })).toEqual({ reason: "duplicate" });
    for (const reason of [undefined, null, "", "   ", "x".repeat(501), 42]) {
      expect(rejectSubmissionSchema.safeParse({ reason }).success).toBe(false);
    }
    expect(rejectSubmissionSchema.safeParse({ reason: "x".repeat(500) }).success).toBe(true);
  });
  it("allows status changes only, not client-controlled role promotion", () => {
    expect(adminUserStatusSchema.parse({ status: "active", role: "admin" })).toEqual({ status: "active" });
    expect(adminUserStatusSchema.parse({ status: "suspended" })).toEqual({ status: "suspended" });
    expect(adminUserStatusSchema.safeParse({ status: "admin" }).success).toBe(false);
  });
  it("strips reserved role/status/audit fields from account and profile inputs", () => {
    const reserved = { role: "admin", status: "active", admin_login_verified_at: "forged" };
    expect(loginSchema.parse({ email: "user@example.invalid", password: "password123", ...reserved })).toEqual({ email: "user@example.invalid", password: "password123" });
    expect(profileUpdateSchema.parse({ full_name: "Name", ...reserved })).toEqual({ full_name: "Name" });
  });
});

describe("submissionSchema", () => {
  it("accepts a valid in-bounds submission", () => {
    const parsed = submissionSchema.safeParse(validSubmission);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Tambal Ban Jaya");
      expect(parsed.data.motorcycle_tyres).toBe(true);
      expect(parsed.data.car_tyres).toBe(false); // default
    }
  });

  it("coerces numeric strings", () => {
    const parsed = submissionSchema.safeParse({ ...validSubmission, lat: "-6.2", lon: "106.8" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.lat).toBe(-6.2);
      expect(parsed.data.lon).toBe(106.8);
    }
  });

  it("rejects out-of-Indonesia latitude", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, lat: 7 });
    expect(r.success).toBe(false);
    if (!r.success) expect(JSON.stringify(r.error.issues)).toMatch(/luar batas/i);
  });

  it("rejects out-of-Indonesia longitude", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, lon: 142 });
    expect(r.success).toBe(false);
  });

  it("rejects a too-short name", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, name: "a" });
    expect(r.success).toBe(false);
  });

  it("treats blank optional fields as undefined", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, city: "", whatsapp: "   " });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.city).toBeUndefined();
      expect(r.data.whatsapp).toBeUndefined();
    }
  });

  it("accepts an http(s) website", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, website: "https://example.com" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.website).toBe("https://example.com");
  });

  it("rejects a javascript: URI in website", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, website: "javascript:alert(1)" });
    expect(r.success).toBe(false);
  });

  it("rejects a javascript: URI in image_url", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, image_url: "javascript:alert(1)" });
    expect(r.success).toBe(false);
  });

  it("treats a blank website as undefined, not a validation failure", () => {
    const r = submissionSchema.safeParse({ ...validSubmission, website: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.website).toBeUndefined();
  });
});

describe("loginSchema", () => {
  it("rejects a bad email", () => {
    expect(loginSchema.safeParse({ email: "not-an-email", password: "password123" }).success).toBe(false);
  });
  it("rejects a short password", () => {
    expect(loginSchema.safeParse({ email: "a@b.c", password: "short" }).success).toBe(false);
  });
  it("accepts a valid login", () => {
    expect(loginSchema.safeParse({ email: "user@example.com", password: "password123" }).success).toBe(true);
  });
});

describe("geocodeSchema", () => {
  it("requires at least 3 chars", () => {
    expect(geocodeSchema.safeParse({ q: "ab" }).success).toBe(false);
    expect(geocodeSchema.safeParse({ q: "abc" }).success).toBe(true);
  });
});

describe("bboxSchema", () => {
  it("rejects minLat > maxLat", () => {
    expect(bboxSchema.safeParse({ minLat: 6, maxLat: -11 }).success).toBe(false);
  });
  it("accepts partial bbox", () => {
    expect(bboxSchema.safeParse({ minLat: -6 }).success).toBe(true);
  });
});

describe("adminDataQuerySchema", () => {
  it("defaults limit to 100", () => {
    const r = adminDataQuerySchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.limit).toBe(100);
  });
  it("rejects an out-of-range limit", () => {
    expect(adminDataQuerySchema.safeParse({ limit: 1000 }).success).toBe(false);
  });
  it("rejects an unknown verified value", () => {
    expect(adminDataQuerySchema.safeParse({ verified: "maybe" }).success).toBe(false);
  });
});

describe("adminUsersQuerySchema", () => {
  it("accepts a search term", () => {
    const r = adminUsersQuerySchema.safeParse({ search: "john@example.com" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.search).toBe("john@example.com");
  });
  it("rejects an oversized search term", () => {
    expect(adminUsersQuerySchema.safeParse({ search: "x".repeat(201) }).success).toBe(false);
  });
});

describe("adminReviewsQuerySchema", () => {
  it("defaults limit to 200", () => {
    const r = adminReviewsQuerySchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.limit).toBe(200);
  });
  it("coerces a numeric rating string", () => {
    const r = adminReviewsQuerySchema.safeParse({ rating: "4" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.rating).toBe(4);
  });
  it("rejects a rating out of 1..5", () => {
    expect(adminReviewsQuerySchema.safeParse({ rating: 6 }).success).toBe(false);
  });
});

describe("isIndonesiaCoordinate", () => {
  it("accepts finite coordinates inside the Indonesia bounds, including the boundary", () => {
    expect(isIndonesiaCoordinate(-6.2, 106.8)).toBe(true);
    expect(isIndonesiaCoordinate(-11, 95)).toBe(true);
    expect(isIndonesiaCoordinate(6, 141)).toBe(true);
  });

  it("rejects non-finite and out-of-bounds coordinates", () => {
    expect(isIndonesiaCoordinate(Number.NaN, 106.8)).toBe(false);
    expect(isIndonesiaCoordinate(-6.2, Number.POSITIVE_INFINITY)).toBe(false);
    expect(isIndonesiaCoordinate(-6.2, Number.NEGATIVE_INFINITY)).toBe(false);
    expect(isIndonesiaCoordinate(-11.1, 106.8)).toBe(false);
    expect(isIndonesiaCoordinate(6.1, 106.8)).toBe(false);
    expect(isIndonesiaCoordinate(-6.2, 94.9)).toBe(false);
    expect(isIndonesiaCoordinate(-6.2, 141.1)).toBe(false);
  });
});
