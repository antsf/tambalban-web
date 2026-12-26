import { describe, expect, it } from "vitest";
import { areaFrom } from "./area";

// Shapes taken from Nominatim reverse answers for public places (accept-language=id).
describe("areaFrom", () => {
  it("reads Jakarta's city from city_district, not from the province in `city`", () => {
    expect(areaFrom({ road: "Jalan Radio Dalam", village: "Gandaria Utara", city_district: "Jakarta Selatan", city: "Daerah Khusus Ibukota Jakarta", "ISO3166-2-lvl4": "ID-JK" }))
      .toEqual({ label: "Jalan Radio Dalam, Jakarta Selatan", city: "Jakarta Selatan", district: null, province: "DKI Jakarta" });
    expect(areaFrom({ suburb: "Kebayoran Baru", city_district: "Jakarta Selatan", "ISO3166-2-lvl4": "ID-JK" }).district).toBe("Kebayoran Baru");
  });
  it("reads Jakarta's city from `city` where there is no city_district", () => {
    expect(areaFrom({ road: "Jalan Imam Bonjol", village: "Menteng", suburb: "Menteng", city: "Jakarta Pusat", "ISO3166-2-lvl4": "ID-JK" }))
      .toEqual({ label: "Jalan Imam Bonjol, Jakarta Pusat", city: "Jakarta Pusat", district: "Menteng", province: "DKI Jakarta" });
  });
  it("uses the regency as the city and the town as the district", () => {
    expect(areaFrom({ village: "Cibinong", town: "Cibinong", county: "Bogor", state: "Jawa Barat" }))
      .toEqual({ label: "Cibinong, Bogor", city: "Bogor", district: "Cibinong", province: "Jawa Barat" });
    expect(areaFrom({ road: "Jalan Veteran", town: "Denpasar Utara", city: "Denpasar", state: "Bali" }).district).toBe("Denpasar Utara");
  });
  it("leaves out what Nominatim does not know, and never repeats a part", () => {
    expect(areaFrom({ city: "Lamongan", county: "Lamongan", state: "Jawa Timur" })).toEqual({ label: "Lamongan", city: "Lamongan", district: null, province: "Jawa Timur" });
    expect(areaFrom({ state: "Papua" })).toEqual({ label: "Papua", city: null, district: null, province: "Papua" });
    expect(areaFrom(undefined)).toEqual({ label: null, city: null, district: null, province: null });
  });
});
