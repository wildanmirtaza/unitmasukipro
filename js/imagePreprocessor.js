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
 * Membuat beberapa variasi canvas potongan (crop) khusus untuk membaca ulang satu token IMEI
 * yang gagal validasi:
 * 1. Binarisasi tegas (menghilangkan halo anti-aliasing di sekitar angka 5 agar tidak terbaca 56/65).
 * 2. Crop langsung dari gambar asli (skala 2.5x tanpa contrast stretching).
 * 3. Crop dari sourceCanvas tanpa perbesaran ekstra (1x) dengan margin putih.
 *
 * @param {HTMLImageElement|null} originalImg
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {{ x0: number, y0: number, x1: number, y1: number }} bbox
 * @returns {HTMLCanvasElement[]}
 */
export function createDigitCropVariants(originalImg, sourceCanvas, bbox) {
  if (!sourceCanvas || !bbox) return [];

  const padX = 14;
  const padY = 10;
  const sx = Math.max(0, Math.floor(bbox.x0 - padX));
  const sy = Math.max(0, Math.floor(bbox.y0 - padY));
  const ex = Math.min(sourceCanvas.width, Math.ceil(bbox.x1 + padX));
  const ey = Math.min(sourceCanvas.height, Math.ceil(bbox.y1 + padY));
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw <= 0 || sh <= 0) return [];

  const variants = [];
  const margin = 24;

  // Variasi 1: Binarisasi tegas pada sourceCanvas (2x)
  const binCanvas = document.createElement('canvas');
  binCanvas.width = sw * 2 + margin * 2;
  binCanvas.height = sh * 2 + margin * 2;
  const binCtx = binCanvas.getContext('2d', { willReadFrequently: true });
  if (binCtx) {
    binCtx.fillStyle = '#ffffff';
    binCtx.fillRect(0, 0, binCanvas.width, binCanvas.height);
    binCtx.imageSmoothingEnabled = true;
    binCtx.imageSmoothingQuality = 'high';
    binCtx.drawImage(sourceCanvas, sx, sy, sw, sh, margin, margin, sw * 2, sh * 2);

    const imgData = binCtx.getImageData(0, 0, binCanvas.width, binCanvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] < 165 ? 0 : 255;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    binCtx.putImageData(imgData, 0, 0);
    variants.push(binCanvas);
  }

  // Variasi 2: Crop langsung dari gambar asli (skala 2.5x tanpa contrast stretching)
  if (originalImg && originalImg.naturalWidth > 0) {
    const ratioX = originalImg.naturalWidth / sourceCanvas.width;
    const ratioY = originalImg.naturalHeight / sourceCanvas.height;
    const osx = sx * ratioX;
    const osy = sy * ratioY;
    const osw = sw * ratioX;
    const osh = sh * ratioY;

    const origCanvas = document.createElement('canvas');
    const targetScale = 2.5;
    origCanvas.width = Math.round(osw * targetScale) + margin * 2;
    origCanvas.height = Math.round(osh * targetScale) + margin * 2;
    const origCtx = origCanvas.getContext('2d');
    if (origCtx) {
      origCtx.fillStyle = '#ffffff';
      origCtx.fillRect(0, 0, origCanvas.width, origCanvas.height);
      origCtx.imageSmoothingEnabled = true;
      origCtx.imageSmoothingQuality = 'high';
      origCtx.drawImage(
        originalImg,
        osx,
        osy,
        osw,
        osh,
        margin,
        margin,
        Math.round(osw * targetScale),
        Math.round(osh * targetScale)
      );
      variants.push(origCanvas);
    }
  }

  // Variasi 3: Crop 1x dari sourceCanvas dengan margin putih
  const plainCanvas = document.createElement('canvas');
  plainCanvas.width = sw + margin * 2;
  plainCanvas.height = sh + margin * 2;
  const plainCtx = plainCanvas.getContext('2d');
  if (plainCtx) {
    plainCtx.fillStyle = '#ffffff';
    plainCtx.fillRect(0, 0, plainCanvas.width, plainCanvas.height);
    plainCtx.drawImage(sourceCanvas, sx, sy, sw, sh, margin, margin, sw, sh);
    variants.push(plainCanvas);
  }

  return variants;
}
