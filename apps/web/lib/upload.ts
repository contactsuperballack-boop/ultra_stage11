/** Shared browser upload helper. Public listing photos are resized before upload to reduce mobile-data use. */
export const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_TYPES = new Set(["image/jpeg", "image/png", "application/pdf"]);
const MAX_SUPPORT_PDF_BYTES = 10 * 1024 * 1024;

export function validateSupportPdf(file: File): void {
  if (file.type !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Please upload a PDF document.");
  }
  if (file.size <= 0 || file.size > MAX_SUPPORT_PDF_BYTES) {
    throw new Error("PDF files must be larger than 0 bytes and 10MB or smaller.");
  }
}

export function validateVerificationDocument(file: File): void {
  if (!ALLOWED_DOC_TYPES.has(file.type)) {
    throw new Error("Please upload a JPG, PNG or PDF.");
  }
  if (file.size > MAX_DOC_BYTES) {
    throw new Error("Identity documents must be 10MB or smaller.");
  }
}
async function optimiseImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || typeof createImageBitmap === "undefined") return file;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (scale === 1 && file.size < 450_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (!blob || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, "");
    return new File([blob], `${base}.webp`, { type: "image/webp", lastModified: Date.now() });
  } finally { bitmap.close(); }
}

export async function uploadFile(
  originalFile: File,
  presign: (input: { contentType: string; contentLength: number }) => Promise<{ uploadUrl: string; publicUrl: string | null; key: string }>,
  options: { optimise?: boolean; purpose?: "listing-photo" | "listing-video" | "listing-model" | "verification-doc" | "support-attachment" } = {}
): Promise<{ publicUrl: string | null; key: string }> {
  if (options.purpose === "verification-doc") validateVerificationDocument(originalFile);
  if (options.purpose === "support-attachment") validateSupportPdf(originalFile);
  const file = options.optimise === false ? originalFile : await optimiseImage(originalFile);
  const { uploadUrl, publicUrl, key } = await presign({ contentType: file.type, contentLength: file.size });
  const res = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!res.ok) throw new Error(`Upload failed (${res.status}). The file may be too large or an unsupported type.`);
  return { publicUrl, key };
}
