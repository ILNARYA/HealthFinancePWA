/**
 * Клиентское сжатие изображений перед отправкой в Gemini relay.
 * PDF передаётся как base64 без перекодирования.
 */

export interface CompressedImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function compressImage(
  file: File,
  maxSide: number = 1600,
  quality: number = 0.8,
): Promise<CompressedImage> {
  if (file.type === 'application/pdf') {
    const base64 = await fileToBase64(file);
    return { dataUrl: `data:application/pdf;base64,${base64}`, base64, mimeType: 'application/pdf' };
  }

  const dataUrl = await readImage(file);
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round((img.width || 1) * scale));
  const h = Math.max(1, Math.round((img.height || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is not available');
  ctx.drawImage(img, 0, 0, w, h);

  const out = canvas.toDataURL('image/jpeg', quality);
  const base64 = out.split(',')[1] || '';
  return { dataUrl: out, base64, mimeType: 'image/jpeg' };
}
