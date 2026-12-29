"use client";
import { useCallback, useEffect, useRef, useState } from "react";

interface PhotoMeta { id: string; sizeBytes: number; uploadedBy: string; createdAt: string; }

/** Compress in the browser: max ~1600px, JPEG ~0.8 — keeps the free
 *  database small and uploads fast on factory mobile data. */
async function compress(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size <= 1_200_000 && file.type === "image/jpeg") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", 0.8));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

/**
 * Optional evidence photos for a document. Camera button on mobile
 * (capture), gallery picker, thumbnails, tap to view full.
 * Never blocks the workflow — save the document first, photo later.
 */
export default function PhotoAttach({ docType, docId, label = "Photo" }: {
  docType: string; docId: string; label?: string;
}) {
  const [photos, setPhotos] = useState<PhotoMeta[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/photos?docType=${docType}&docId=${encodeURIComponent(docId)}`);
      const j = await r.json().catch(() => ({}));
      if (r.ok) setPhotos(j.photos ?? []);
    } catch { /* badge simply stays hidden offline */ }
  }, [docType, docId]);
  useEffect(() => { void load(); }, [load]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      for (const file of Array.from(files).slice(0, 5)) {
        const blob = await compress(file);
        const form = new FormData();
        form.append("docType", docType);
        form.append("docId", docId);
        form.append("photo", blob, "photo.jpg");
        const r = await fetch("/api/photos", { method: "POST", body: form });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setErr(j.error || "Photo upload failed."); break; }
      }
      await load();
    } finally { setBusy(false); }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Remove this photo?")) return;
    const r = await fetch(`/api/photos/${id}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErr(j.error || "Photo delete failed.");
    await load();
  };

  const count = photos?.length ?? 0;
  return (
    <span className="photo-attach">
      <button type="button" className="btn btn-ghost btn-sm"
        onClick={() => setOpen(!open)} aria-expanded={open}>
        {label}{count > 0 ? ` (${count})` : ""}
      </button>
      {open && (
        <span className="photo-panel">
          {err && <span className="alert alert-error photo-err">{err}</span>}
          <span className="photo-thumbs">
            {(photos ?? []).map((p) => (
              <span key={p.id} className="photo-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${p.id}`} alt="Document photo" loading="lazy"
                  onClick={() => setView(p.id)} />
                <button type="button" className="photo-del" title="Remove photo" aria-label="Remove photo"
                  onClick={() => void remove(p.id)}>Remove</button>
              </span>
            ))}
            {count === 0 && <span className="muted">No photos yet. Attach a photo of the goods as evidence (optional).</span>}
          </span>
          <span className="flex photo-actions">
            <button type="button" className="btn btn-sm" disabled={busy}
              onClick={() => cameraRef.current?.click()}>
              {busy ? "Uploading…" : "Take photo with camera"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
              onClick={() => galleryRef.current?.click()}>Choose from gallery</button>
          </span>
          <span className="muted photo-note">Maximum 5 photos; each photo is compressed automatically.</span>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
            onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        </span>
      )}
      {view && (
        <span className="photo-lightbox" onClick={() => setView(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/photos/${view}`} alt="Document photo full size" />
        </span>
      )}
    </span>
  );
}

/** Print reference: "Photos attached: 2 (view in the software)". */
export function PhotoCountNote({ docType, docId }: { docType: string; docId: string }) {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    fetch(`/api/photos?docType=${docType}&docId=${encodeURIComponent(docId)}`)
      .then((r) => r.json()).then((j) => setCount(j.photos?.length ?? 0))
      .catch(() => setCount(0));
  }, [docType, docId]);
  if (!count) return null;
  return <p className="muted">Photos attached: {count} (open the document in the software to view)</p>;
}
