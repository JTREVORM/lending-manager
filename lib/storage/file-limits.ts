export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Accepted image types for a photograph.
 *
 * SVG is **excluded deliberately**, and it is the one exclusion worth
 * explaining: an SVG is a document that can contain script, so a stored SVG
 * served from the same origin is a cross-site scripting vector dressed as a
 * picture. Nobody photographs a client with a vector camera, so nothing is
 * lost. HEIC is included because iPhones produce it by default.
 */
export const ALLOWED_PHOTO_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
] as const;

/** An identity document may also be a scan, so PDF is accepted here. */
export const ALLOWED_DOCUMENT_MIME_TYPES = [
  ...ALLOWED_PHOTO_MIME_TYPES,
  'application/pdf',
] as const;

export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

export function isAllowedPhotoMimeType(value: string): boolean {
  return (ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(value);
}

export function isAllowedDocumentMimeType(value: string): boolean {
  return (ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(value);
}
