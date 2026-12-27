import { createDigitCropVariants } from './imagePreprocessor.js';
import { isValidLuhn } from './validator.js';

/**
 * OCR Engine Module
 * Menjalankan Tesseract.js langsung di browser tanpa mengirim data ke server.
 */

const STATUS_LABELS = {
  'loading tesseract core': 'Memuat mesin Tesseract...',
  'initializing tesseract': 'Menginisialisasi OCR...',
  'initialized tesseract': 'Mesin OCR siap...',
  'loading language traineddata': 'Mengunduh model bahasa OCR...',
  'loaded language traineddata': 'Model bahasa siap...',
  'initializing api': 'Menyiapkan pengenalan teks...',
  'recognizing text': 'Membaca teks pada nota...',
};

/**
 * Menerjemahkan status internal Tesseract ke pesan yang mudah dipahami.
 * @param {string} rawStatus
 * @returns {string}
 */
function formatStatus(rawStatus) {
  const key = String(rawStatus || '').toLowerCase();
  return STATUS_LABELS[key] || 'Memproses OCR...';
}

/**
 * Menjalankan OCR pada elemen gambar/canvas menggunakan Tesseract.js.
 * @param {HTMLCanvasElement|HTMLImageElement|string} imageSource
 * @param {(info: { status: string, progress: number }) => void} [onProgress]
 * @returns {Promise<{ text: string, confidence: number }>}
 */
export async function runOCR(imageSource, onProgress) {
  if (typeof window === 'undefined' || !window.Tesseract) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        'Koneksi internet terputus dan library OCR belum termuat. Hubungkan internet untuk memuat model OCR.'
      );
    }
    throw new Error(
      'Library Tesseract.js gagal dimuat dari CDN. Periksa koneksi internet Anda lalu muat ulang halaman.'
    );
  }

  let worker = null;

  try {
    worker = await window.Tesseract.createWorker('eng', 1, {
      logger: (message) => {
        if (typeof onProgress === 'function') {
          onProgress({
            status: formatStatus(message.status),
            progress: typeof message.progress === 'number' ? message.progress : 0,
          });
        }
      },
    });

    await worker.setParameters({
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '1',
    });

    const result = await worker.recognize(imageSource);
    const text = result?.data?.text ? result.data.text.trim() : '';
    const confidence = typeof result?.data?.confidence === 'number' ? result.data.confidence : 0;
    const words = Array.isArray(result?.data?.words) ? result.data.words : [];

    if (!text) {
      throw new Error(
        'OCR tidak menemukan teks yang dapat dibaca pada gambar. Coba unggah foto nota yang lebih jelas.'
      );
    }

    return { text, confidence, words };
  } catch (err) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error(
        'Koneksi internet terputus saat mengunduh model OCR. Pastikan internet aktif untuk pemuatan pertama.'
      );
    }

    const msg = err?.message || String(err);
    if (/failed to fetch|network|load|importScripts/i.test(msg)) {
      throw new Error(
        'Gagal mengunduh model OCR karena gangguan jaringan. Periksa koneksi internet Anda dan coba lagi.'
      );
    }

    throw err instanceof Error ? err : new Error(msg);
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Abaikan error saat menutup worker
      }
    }
  }
}

/**
 * Membaca ulang potongan gambar IMEI yang gagal validasi menggunakan beberapa variasi
 * crop (binarisasi, gambar asli, 1x) dalam mode baris tunggal khusus angka (0-9).
 * Berhenti segera jika ditemukan hasil 15 digit yang lolos checksum Luhn.
 *
 * @param {HTMLImageElement|null} originalImg
 * @param {HTMLCanvasElement} sourceCanvas
 * @param {Array<{ text: string, bbox: { x0: number, y0: number, x1: number, y1: number } }>} words
 * @param {string[]} targetTokens
 * @param {(info: { status: string, progress: number }) => void} [onProgress]
 * @returns {Promise<Map<string, string>>}
 */
export async function refineImeiCrops(originalImg, sourceCanvas, words, targetTokens, onProgress) {
  const refinedMap = new Map();
  if (!sourceCanvas || !Array.isArray(words) || !Array.isArray(targetTokens) || targetTokens.length === 0) {
    return refinedMap;
  }

  if (typeof window === 'undefined' || !window.Tesseract) {
    return refinedMap;
  }

  let worker = null;
  try {
    worker = await window.Tesseract.createWorker('eng', 1);
    await worker.setParameters({
      tessedit_pageseg_mode: '7',
      tessedit_char_whitelist: '0123456789',
    });

    const usedWordIndices = new Set();

    for (let i = 0; i < targetTokens.length; i += 1) {
      const token = targetTokens[i];
      if (typeof onProgress === 'function') {
        onProgress({
          status: `Memverifikasi ulang IMEI bermasalah (${i + 1}/${targetTokens.length})...`,
          progress: (i + 1) / targetTokens.length,
        });
      }

      const wordIdx = words.findIndex((w, idx) => {
        if (usedWordIndices.has(idx)) return false;
        const cleaned = String(w.text || '').replace(/[^0-9A-Za-z]/g, '');
        return cleaned === token;
      });

      if (wordIdx === -1) continue;
      usedWordIndices.add(wordIdx);

      const variants = createDigitCropVariants(originalImg, sourceCanvas, words[wordIdx].bbox);
      let fallback15 = '';

      for (const cropCanvas of variants) {
        const res = await worker.recognize(cropCanvas);
        const digits = String(res?.data?.text || '').replace(/\D/g, '');
        if (isValidLuhn(digits)) {
          refinedMap.set(token, digits);
          fallback15 = '';
          break;
        }
        if (!fallback15 && digits.length === 15) {
          fallback15 = digits;
        }
      }

      if (!refinedMap.has(token) && fallback15) {
        refinedMap.set(token, fallback15);
      }
    }

    return refinedMap;
  } catch {
    return refinedMap;
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Abaikan error saat menutup worker
      }
    }
  }
}
