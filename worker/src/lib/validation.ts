import { z } from "zod";

export const INDONESIA_BOUNDS = {
  minLat: -11.0,
  maxLat: 6.0,
  minLng: 95.0,
  maxLng: 141.0,
} as const;

export function isInsideIndonesia(lat: number, lon: number): boolean {
  return (
    lat >= INDONESIA_BOUNDS.minLat &&
    lat <= INDONESIA_BOUNDS.maxLat &&
    lon >= INDONESIA_BOUNDS.minLng &&
    lon <= INDONESIA_BOUNDS.maxLng
  );
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? undefined : v))
    .optional();

/** Like optionalText, but rejects anything not an http(s) URL — blocks javascript: and other schemes. */
const optionalHttpUrl = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? undefined : v))
    .optional()
    .refine((v) => v === undefined || /^https?:\/\//i.test(v), {
      message: "URL harus dimulai dengan http:// atau https://",
    });

const workshopFields = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(200),
  lat: z.coerce.number("Latitude harus berupa angka"),
  lon: z.coerce.number("Longitude harus berupa angka"),
  address: optionalText(500),
  city: optionalText(100),
  province: optionalText(100),
  district: optionalText(100),
  phone: optionalText(30),
  whatsapp: optionalText(30),
  website: optionalHttpUrl(200),
  instagram: optionalText(100),
  opening_hours: optionalText(100),
  image_url: optionalHttpUrl(500),
  motorcycle_tyres: z.coerce.boolean().optional().default(false),
  car_tyres: z.coerce.boolean().optional().default(false),
  truck_tyres: z.coerce.boolean().optional().default(false),
  tubeless_repair: z.coerce.boolean().optional().default(false),
  vulcanizer: z.coerce.boolean().optional().default(false),
  balancing: z.coerce.boolean().optional().default(false),
  spooring: z.coerce.boolean().optional().default(false),
  roadside_service: z.coerce.boolean().optional().default(false),
});

const insideIndonesia = (v: { lat: number; lon: number }) => isInsideIndonesia(v.lat, v.lon);
const outsideMessage = { message: "Lokasi di luar batas wilayah Indonesia", path: ["lat"] };

export const submissionSchema = workshopFields.refine(insideIndonesia, outsideMessage);

/** The web form also has "Nomor ini juga WhatsApp": a checkbox, so text such as "true" or "false". */
export const webSubmissionSchema = workshopFields
  .extend({ phone_is_whatsapp: z.boolean().or(z.stringbool()).optional() })
  .refine(insideIndonesia, outsideMessage);

/** "Lengkapi atau perbarui data" (F5): the add form's fields without the pin, plus a note. */
export const changeSchema = workshopFields
  .pick({
    name: true, address: true, phone: true, opening_hours: true, image_url: true, motorcycle_tyres: true, car_tyres: true,
    truck_tyres: true, tubeless_repair: true, vulcanizer: true, balancing: true, spooring: true, roadside_service: true,
  })
  .extend({ phone_is_whatsapp: z.boolean().or(z.stringbool()).optional(), note: optionalText(500) });

/** An emptied box must not pass as 0: latitude 0 is inside Indonesia. */
const coordinate = (message: string) => z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number(message));

/** "Lokasi pin salah" (F5): the new point and a note. */
export const locationChangeSchema = z
  .object({ lat: coordinate("Latitude harus berupa angka"), lon: coordinate("Longitude harus berupa angka"), note: optionalText(500) })
  .refine(insideIndonesia, outsideMessage);

/** "Bengkel sudah tutup" and "Ini data ganda" (F5). */
export const reportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("closed"), state: z.enum(["closed", "moved", "unsure"], "Pilih keadaannya dulu."), note: optionalText(500) }),
  z.object({ kind: z.literal("duplicate"), other_id: z.uuid("Pilih bengkel yang sama dulu."), note: optionalText(500) }),
]);

/** A pin to reverse geocode (the add form). */
export const pointSchema = z.object({ lat: z.coerce.number(), lon: z.coerce.number() }).refine(insideIndonesia, outsideMessage);

/** The admin's edit form: a submission's rules. The photo can only be kept or removed, never set. */
export const adminEditSchema = workshopFields
  .omit({ image_url: true })
  .extend({ remove_image: z.coerce.boolean().optional().default(false), publish: z.enum(["0", "1"]).default("0") })
  .refine(insideIndonesia, outsideMessage);

export type SubmissionInput = z.infer<typeof submissionSchema>;

export const loginSchema = z.object({
  email: z.string().trim().email("Email tidak valid").max(254),
  password: z.string().min(8, "Password minimal 8 karakter").max(200),
});

export const geocodeSchema = z.object({
  q: z.string().trim().min(3, "Pencarian minimal 3 karakter").max(200),
});

export const adminLoginSchema = z.object({
  password: z.string().min(1).max(200),
});

export const adminDataQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  verified: z.enum(["true", "false"]).optional(),
  source: z.enum(["user", "osm"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export const DATA_FILTERS = ["belum-tayang", "tanpa-nomor", "tanpa-foto", "alamat-kosong", "tanpa-kota", "tanpa-jam"] as const;
/** The web Data page only; /api/v2 keeps adminDataQuerySchema. */
export const adminDataViewSchema = adminDataQuerySchema.extend({ filter: z.enum(DATA_FILTERS).optional() });

export const adminUsersQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
});

export const adminReviewsQuerySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
});

export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1, "Rating minimal 1").max(5, "Rating maksimal 5"),
  comment: optionalText(1000),
});

/** Left out: unchanged. Sent empty: null, so the field is emptied. */
const editable = (max: number) => z.string().trim().max(max).transform((v) => v || null).optional();

export const profileUpdateSchema = z.object({
  username: editable(50),
  full_name: editable(100),
  phone: editable(30),
  avatar_url: editable(500).refine((v) => !v || /^https?:\/\//i.test(v), { message: "URL harus dimulai dengan http:// atau https://" }),
});

export const bboxSchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    minLat: z.coerce.number().optional(),
    maxLat: z.coerce.number().optional(),
    minLng: z.coerce.number().optional(),
    maxLng: z.coerce.number().optional(),
    near: z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/).transform((v) => v.split(",").map(Number) as [number, number]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .refine(
    (v) =>
      v.minLat === undefined || v.maxLat === undefined || v.minLat <= v.maxLat,
    { message: "minLat > maxLat" },
  );
