/**
 * IMEI Extractor Module
 * Mengekstrak nomor IMEI dan mengelompokkannya ke produk yang sesuai
 * berdasarkan urutan baris pada teks hasil OCR.
 */

import { extractPcsFromLine, parseProductLine } from './productParser.js';

/**
 * Mengekstrak kandidat IMEI dari satu baris teks.
 * Mendukung beberapa IMEI dalam satu baris (berjajar horizontal).
 * Tidak menghapus IMEI yang tidak lengkap (12-14 atau 16-17 digit) agar tetap
 * dapat diperiksa dan dikoreksi oleh pengguna.
 *
 * @param {string} line
 * @returns {Array<{ imei: string, hasOcrCharIssue: boolean, rawToken: string }>}
 */
export function extractImeisFromLine(line) {
  const results = [];
  // Abaikan baris yang jelas merupakan header/footer nota tanpa IMEI
  const tokens = String(line || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  for (const rawToken of tokens) {
    // Bersihkan tanda baca di awal/akhir token
    const cleaned = rawToken.replace(/^[^0-9A-Za-z]+|[^0-9A-Za-z]+$/g, '');
    if (!cleaned) continue;

    // Kasus 1: Token murni angka 12 - 17 digit (15 digit = standar, selain itu = tidak lengkap/berlebih)
    if (/^\d{12,17}$/.test(cleaned)) {
      results.push({
        imei: cleaned,
        hasOcrCharIssue: false,
        rawToken: cleaned,
      });
      continue;
    }

    // Kasus 2: Token panjang 13 - 17 karakter yang mayoritas angka (>= 11 digit)
    // dengan kemungkinan karakter OCR keliru (misal O, I, l, S, B)
    const digitCount = (cleaned.match(/\d/g) || []).length;
    if (cleaned.length >= 13 && cleaned.length <= 17 && digitCount >= 11 && /^[0-9OoIlSsBbZzGg]+$/.test(cleaned)) {
      results.push({
        imei: cleaned,
        hasOcrCharIssue: true,
        rawToken: cleaned,
      });
    }
  }

  return results;
}

/**
 * Memproses seluruh teks OCR menjadi daftar kelompok produk dan baris unit (IMEI + Produk).
 *
 * @param {string} ocrText
 * @returns {{
 *   groups: Array<{
 *     groupId: number,
 *     productName: string,
 *     expectedPcs: number|null,
 *     productIssues: string[],
 *     imeiCount: number
 *   }>,
 *   units: Array<{
 *     id: string,
 *     groupId: number,
 *     imei: string,
 *     productName: string,
 *     expectedPcs: number|null,
 *     productIssues: string[],
 *     hasOcrCharIssue: boolean
 *   }>
 * }}
 */
export function extractUnitsFromText(ocrText) {
  const lines = String(ocrText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const groups = [];
  const units = [];
  let currentGroup = null;
  let groupCounter = 0;
  let unitCounter = 0;

  for (const line of lines) {
    const parsedProduct = parseProductLine(line);

    if (parsedProduct.isProduct) {
      groupCounter += 1;
      currentGroup = {
        groupId: groupCounter,
        productName: parsedProduct.formattedName,
        expectedPcs: parsedProduct.pcsCount,
        productIssues: [...parsedProduct.issues],
        imeiCount: 0,
      };
      groups.push(currentGroup);

      // Cek apakah ada IMEI yang menempel di baris yang sama dengan nama produk
      const inlineImeis = extractImeisFromLine(line);
      for (const item of inlineImeis) {
        unitCounter += 1;
        currentGroup.imeiCount += 1;
        units.push({
          id: `unit-${unitCounter}`,
          groupId: currentGroup.groupId,
          imei: item.imei,
          productName: currentGroup.productName,
          expectedPcs: currentGroup.expectedPcs,
          productIssues: [...currentGroup.productIssues],
          hasOcrCharIssue: item.hasOcrCharIssue,
        });
      }
      continue;
    }

    // Cek keterangan PCS pada baris terpisah di bawah produk
    const pcsOnLine = extractPcsFromLine(line);
    if (pcsOnLine !== null && currentGroup && currentGroup.expectedPcs === null) {
      currentGroup.expectedPcs = pcsOnLine;
      // Sinkronkan expectedPcs pada unit yang sudah masuk di grup ini
      for (const u of units) {
        if (u.groupId === currentGroup.groupId) {
          u.expectedPcs = pcsOnLine;
        }
      }
    }

    // Ekstrak IMEI pada baris ini
    const lineImeis = extractImeisFromLine(line);
    if (lineImeis.length > 0) {
      if (!currentGroup) {
        groupCounter += 1;
        currentGroup = {
          groupId: groupCounter,
          productName: 'IPHONE PRODUK TIDAK DIKENALI SECOND',
          expectedPcs: null,
          productIssues: ['Nama produk tidak ditemukan sebelum IMEI ini'],
          imeiCount: 0,
        };
        groups.push(currentGroup);
      }

      for (const item of lineImeis) {
        unitCounter += 1;
        currentGroup.imeiCount += 1;
        units.push({
          id: `unit-${unitCounter}`,
          groupId: currentGroup.groupId,
          imei: item.imei,
          productName: currentGroup.productName,
          expectedPcs: currentGroup.expectedPcs,
          productIssues: [...currentGroup.productIssues],
          hasOcrCharIssue: item.hasOcrCharIssue,
        });
      }
    }
  }

  return { groups, units };
}
