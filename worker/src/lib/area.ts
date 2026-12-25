/**
 * Nominatim's address parts as our city, district and province. Jakarta is the odd one: `city` holds
 * the province and `city_district` holds the city.
 */
export function areaFrom(a: Record<string, string | undefined> = {}) {
  const jakarta = a["ISO3166-2-lvl4"] === "ID-JK";
  const city = jakarta ? a.city_district : (a.city ?? a.county ?? a.town);
  const district = [a.city_district, a.town, a.municipality, a.suburb].find((part) => part && part !== city);
  const province = jakarta ? "DKI Jakarta" : a.state;
  const label = [...new Set([a.road ?? a.village ?? a.suburb, city ?? province])].filter(Boolean).join(", ");
  return { label: label || null, city: city ?? null, district: district ?? null, province: province ?? null };
}
