/**
 * Client-side receipt preparation: File → downscaled JPEG data URL.
 * Downscaling keeps uploads small (phone photos are 3-12MB) and stays
 * under the server's 3MB cap. Falls back to the raw data URL when canvas
 * is unavailable (e.g. jsdom) — the server still validates mime + size.
 */
export async function fileToReceiptDataUrl(file: File, maxDim = 1600): Promise<string> {
  const raw = await readAsDataUrl(file);
  try {
    if (typeof document === 'undefined' || typeof Image === 'undefined') return raw;
    const img = await loadImage(raw);
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return raw;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', 0.82);
    // Never upscale by accident: keep whichever payload is smaller.
    return out.length < raw.length ? out : raw;
  } catch {
    return raw; // exotic file or no canvas — server-side validation is the gate
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('Failed to read file'));
    fr.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}
