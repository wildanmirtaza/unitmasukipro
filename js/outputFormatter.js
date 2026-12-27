/**
 * Output Formatter Module
 * Menghasilkan teks output akhir sesuai format standar:
 * IMEI IPHONE [MODEL] [KAPASITAS] [WARNA] SECOND [WIFI ONLY]
 */

import { normalizeProductName } from './productParser.js';

/**
 * Memformat satu baris unit menjadi teks output standar.
 * @param {{ imei: string, productName: string }} unit
 * @param {boolean} wifiOnly
 * @returns {string}
 */
export function formatOutputLine(unit, wifiOnly = false) {
  const imei = String(unit.imei || '').trim();
  let product = normalizeProductName(unit.productName || '');

  if (wifiOnly && product) {
    // Pastikan tidak ada duplikasi WIFI ONLY
    const withoutWifi = product.replace(/\bWIFI\s+ONLY\b/g, '').replace(/\s+/g, ' ').trim();
    if (/\bSECOND\b/.test(withoutWifi)) {
      product = withoutWifi.replace(/\bSECOND\b/, 'SECOND WIFI ONLY');
    } else {
      product = `${withoutWifi} WIFI ONLY`.trim();
    }
    product = product.replace(/\s+/g, ' ').trim();
  }

  return [imei, product].filter(Boolean).join(' ').trim();
}

/**
 * Memformat seluruh daftar unit menjadi string multi-baris siap salin.
 * Satu IMEI per baris, tanpa bullet, tanpa numbering, tanpa baris kosong.
 *
 * @param {Array<{ imei: string, productName: string }>} units
 * @param {boolean} wifiOnly
 * @returns {string}
 */
export function formatOutputText(units, wifiOnly = false) {
  if (!Array.isArray(units) || units.length === 0) {
    return '';
  }

  return units
    .map((unit) => formatOutputLine(unit, wifiOnly))
    .filter((line) => line.length > 0)
    .join('\n');
}
