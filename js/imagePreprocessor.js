/**
 * Image Preprocessing Module
 * Menggunakan Canvas API untuk menyiapkan gambar nota sebelum diproses OCR.
 */

const SUPPORTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

/**
 * Validasi tipe file gambar yang didukung (JPG, JPEG, PNG, WEBP).
 * @param {File} file
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateImageFile(file) {
  if (!file) {
    return { valid: false, error: 'Tidak ada file gambar yang dipilih.' };
  }

  const hasValidMime = SUPPORTED_MIME_TYPES.has(file.type.toLowerCase());
  const hasValidExt = SUPPORTED_EXTENSIONS.test(file.name || '');

  if (!hasValidMime && !hasValidExt) {
    return {
      valid: false,
      error: 'Format file tidak didukung. Gunakan gambar JPG, JPEG, PNG, atau WEBP.',
    };
  }

  if (file.size === 0) {
    return { valid: false, error: 'File gambar kosong atau rusak.' };
  }

  return { valid: true };
}

/**
 * Memuat File menjadi HTMLImageElement.
 * @param {File} file
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        reject(new Error('Gambar tidak terbaca atau dimensi gambar tidak valid.'));
        return;
      }
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal membaca gambar. Pastikan file gambar tidak rusak.'));
    };

    img.src = objectUrl;
  });
}

/**
 * Melakukan preprocessing pada gambar menggunakan Canvas API:
 * - Upscaling untuk teks kecil agar digit IMEI lebih tajam.
 * - Konversi grayscale.
 * - Peregangan kontras (contrast stretching) agar teks lebih tegas dari latar belakang.
 *
 * @param {File} file
 * @param {{ enabled?: boolean }} options
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function preprocessImage(file, options = { enabled: true }) {
  const img = await loadImageFromFile(file);
  const enabled = options.enabled !== false;

  const srcWidth = img.naturalWidth;
  const srcHeight = img.naturalHeight;

  // Tentukan faktor skala: perbesar gambar kecil/menengah agar OCR digit lebih akurat
  let scale = 1;
  if (enabled) {
    if (srcWidth < 1400) {
      scale = Math.min(2.5, 2200 / srcWidth);
    } else if (srcWidth < 2000) {
      scale = 1.5;
    }
  }

  const targetWidth = Math.round(srcWidth * scale);
  const targetHeight = Math.round(srcHeight * scale);

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Browser tidak mendukung Canvas 2D untuk memproses gambar.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  if (!enabled) {
    return canvas;
  }

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const data = imageData.data;
  const pixelCount = targetWidth * targetHeight;
  const grays = new Uint8ClampedArray(pixelCount);

  // 1. Konversi ke grayscale dan bangun histogram
  const histogram = new Uint32Array(256);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    grays[p] = lum;
    histogram[lum] += 1;
  }

  // 2. Cari batas bawah (0.2%) dan batas atas (99.5%) untuk peregangan kontras ringan
  let low = 0;
  let high = 255;
  const lowTarget = pixelCount * 0.002;
  const highTarget = pixelCount * 0.995;

  let cumulative = 0;
  for (let v = 0; v < 256; v += 1) {
    cumulative += histogram[v];
    if (cumulative >= lowTarget) {
      low = v;
      break;
    }
  }

  cumulative = 0;
  for (let v = 0; v < 256; v += 1) {
    cumulative += histogram[v];
    if (cumulative >= highTarget) {
      high = v;
      break;
    }
  }

  const range = Math.max(1, high - low);

  // 3. Terapkan contrast stretching ringan tanpa gamma berlebih agar lekukan angka 5/3 tidak tertutup
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    let val = ((grays[p] - low) * 255) / range;
    if (val < 0) val = 0;
    if (val > 255) val = 255;
    val = Math.round(val);

    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Membuat canvas potongan (crop) khusus untuk membaca ulang satu token IMEI
 * dengan perbesaran ekstra dan margin putih agar LSTM Tesseract lebih akurat.
 *
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {{ x0: number, y0: number, x1: number, y1: number }} bbox
 * @returns {HTMLCanvasElement|null}
 */
export function createDigitCropCanvas(sourceCanvas, bbox) {
  if (!sourceCanvas || !bbox) return null;

  const padX = 14;
  const padY = 10;
  const sx = Math.max(0, Math.floor(bbox.x0 - padX));
  const sy = Math.max(0, Math.floor(bbox.y0 - padY));
  const ex = Math.min(sourceCanvas.width, Math.ceil(bbox.x1 + padX));
  const ey = Math.min(sourceCanvas.height, Math.ceil(bbox.y1 + padY));
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw <= 0 || sh <= 0) return null;

  const upscale = 2;
  const margin = 24;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw * upscale + margin * 2;
  outCanvas.height = sh * upscale + margin * 2;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, margin, margin, sw * upscale, sh * upscale);

  return outCanvas;
}
