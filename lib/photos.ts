import { randomUUID } from "crypto";
import { getPool } from "./db";
import { loadState, writeAudit } from "./server-state";
import type { AuthUser, DB } from "./types";

/**
 * Document photos (gate / QC / rejection / GRN / dispatch / challan
 * return / sales return). Optional evidence photos — never a mandatory
 * step. Stored in Postgres as bytea, served only through the
 * authenticated API (no public URLs).
 *
 * Free-tier safety: the browser compresses to max ~1600px JPEG before
 * upload; the server still enforces type + size + count limits, so a
 * tampered client cannot fill the database.
 */
export const PHOTO_DOC_TYPES = [
  "gate", "grn", "rejection", "dispatch", "challan", "challan_return", "sales_return",
] as const;
export type PhotoDocType = (typeof PHOTO_DOC_TYPES)[number];

export const MAX_PHOTOS_PER_DOC = 5;
export const MAX_PHOTO_BYTES = 1_500_000; // ~1.5 MB after compression
const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

let schemaReady: Promise<void> | null = null;
export async function ensurePhotoTables() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_document_photos (
        id TEXT PRIMARY KEY,
        doc_type TEXT NOT NULL CHECK (doc_type IN
          ('gate','grn','rejection','dispatch','challan','challan_return','sales_return')),
        doc_id TEXT NOT NULL,
        doc_number TEXT NOT NULL DEFAULT '',
        mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
        size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= ${MAX_PHOTO_BYTES}),
        data BYTEA NOT NULL,
        uploaded_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_boss_photos_doc
        ON boss_document_photos(doc_type, doc_id);`);
    })().catch((e) => { schemaReady = null; throw e; });
  }
  await schemaReady;
}

function findDoc(db: DB, type: PhotoDocType, id: string): { number: string } | null {
  const lists: Record<PhotoDocType, { id: string; number: string }[]> = {
    gate: db.gateEntries, grn: db.grns, rejection: db.rejections,
    dispatch: db.dispatches, challan: db.challans,
    challan_return: db.challanReturns, sales_return: db.salesReturns,
  };
  return lists[type].find((x) => x.id === id) ?? null;
}

/** Magic-byte check so a renamed file cannot pass as an image. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return "image/jpeg";
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
    return "image/png";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

export interface PhotoMeta {
  id: string; docType: string; docId: string; docNumber: string;
  mime: string; sizeBytes: number; uploadedBy: string; createdAt: string;
}
const toMeta = (r: Record<string, unknown>): PhotoMeta => ({
  id: String(r.id), docType: String(r.doc_type), docId: String(r.doc_id),
  docNumber: String(r.doc_number), mime: String(r.mime),
  sizeBytes: Number(r.size_bytes), uploadedBy: String(r.uploaded_by),
  createdAt: new Date(r.created_at as string).toISOString(),
});

export async function listPhotos(type: PhotoDocType, docId: string): Promise<PhotoMeta[]> {
  await ensurePhotoTables();
  const res = await getPool().query(
    `SELECT id, doc_type, doc_id, doc_number, mime, size_bytes, uploaded_by, created_at
     FROM boss_document_photos WHERE doc_type=$1 AND doc_id=$2 ORDER BY created_at ASC`,
    [type, docId]);
  return res.rows.map(toMeta);
}

/** Counts for badges: { "gate:<id>": 2, ... } */
export async function photoCounts(): Promise<Record<string, number>> {
  await ensurePhotoTables();
  const res = await getPool().query(
    `SELECT doc_type, doc_id, count(*)::int AS c FROM boss_document_photos
     GROUP BY doc_type, doc_id`);
  const out: Record<string, number> = {};
  for (const r of res.rows) out[`${r.doc_type}:${r.doc_id}`] = r.c as number;
  return out;
}

export type PhotoResult =
  | { ok: true; photo: PhotoMeta }
  | { ok: false; status: number; error: string };

export async function addPhoto(
  user: AuthUser, type: string, docId: string, declaredMime: string, buf: Buffer
): Promise<PhotoResult> {
  if (!(PHOTO_DOC_TYPES as readonly string[]).includes(type))
    return { ok: false, status: 400, error: "A photo cannot be attached to this document type." };
  const docType = type as PhotoDocType;
  if (!buf.length)
    return { ok: false, status: 400, error: "The photo file is empty. Please take the photo again." };
  if (buf.length > MAX_PHOTO_BYTES)
    return { ok: false, status: 413, error: `The photo is too large (${(buf.length / 1048576).toFixed(1)} MB). The limit is 1.5 MB — the app compresses photos before sending, please try again.` };
  const sniffed = sniffImage(buf);
  if (!sniffed || !ALLOWED[sniffed])
    return { ok: false, status: 415, error: "Only a photo (JPEG / PNG / WebP) can be attached. This file does not look like a photo." };
  if (declaredMime && declaredMime !== sniffed)
    return { ok: false, status: 415, error: "Photo type does not match. Please choose an actual photo file." };

  const { db } = await loadState();
  const doc = findDoc(db, docType, docId);
  if (!doc)
    return { ok: false, status: 404, error: "Document not found. Save the document first, then attach the photo." };

  await ensurePhotoTables();
  const count = await getPool().query(
    "SELECT count(*)::int AS c FROM boss_document_photos WHERE doc_type=$1 AND doc_id=$2",
    [docType, docId]);
  if ((count.rows[0].c as number) >= MAX_PHOTOS_PER_DOC)
    return { ok: false, status: 400, error: `A maximum of ${MAX_PHOTOS_PER_DOC} photos can be attached to one document. Please remove an old photo first (Manager).` };

  const id = randomUUID();
  const res = await getPool().query(
    `INSERT INTO boss_document_photos
       (id, doc_type, doc_id, doc_number, mime, size_bytes, data, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id, doc_type, doc_id, doc_number, mime, size_bytes, uploaded_by, created_at`,
    [id, docType, docId, doc.number, sniffed, buf.length, buf, user.username]);
  await writeAudit(user.username, "photo_add", docType,
    `Photo attached to ${doc.number} (${Math.round(buf.length / 1024)} KB, ${sniffed})`);
  return { ok: true, photo: toMeta(res.rows[0]) };
}

export async function getPhoto(id: string): Promise<{ mime: string; data: Buffer } | null> {
  await ensurePhotoTables();
  const res = await getPool().query(
    "SELECT mime, data FROM boss_document_photos WHERE id=$1", [id]);
  if (!res.rows[0]) return null;
  return { mime: String(res.rows[0].mime), data: res.rows[0].data as Buffer };
}

/**
 * Delete rule: the uploader may remove their own photo the same day
 * (galti se lag gayi); after that, or for anyone else's photo, only
 * the Manager. Every delete is audit-logged.
 */
export async function deletePhoto(
  user: AuthUser, id: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  await ensurePhotoTables();
  const res = await getPool().query(
    `SELECT doc_type, doc_number, uploaded_by, created_at
     FROM boss_document_photos WHERE id=$1`, [id]);
  const row = res.rows[0];
  if (!row) return { ok: false, status: 404, error: "Photo not found." };
  const sameDay = new Date(row.created_at).toDateString() === new Date().toDateString();
  const own = row.uploaded_by === user.username;
  if (user.role !== "manager" && !(own && sameDay))
    return { ok: false, status: 403, error: "Only the Manager can remove this photo (you can remove a photo you attached today yourself)." };
  await getPool().query("DELETE FROM boss_document_photos WHERE id=$1", [id]);
  await writeAudit(user.username, "photo_delete", String(row.doc_type),
    `Photo deleted from ${row.doc_number} (uploaded by @${row.uploaded_by})`);
  return { ok: true };
}
