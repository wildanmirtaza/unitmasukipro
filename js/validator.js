/**
 * Validation Module
 * Memvalidasi panjang IMEI (15 digit), checksum Luhn, duplikasi,
 * kesesuaian jumlah IMEI vs PCS, dan kelengkapan nama produk.
 */

/**
 * Menghitung dan memeriksa checksum Luhn untuk string angka 15 digit.
 * @param {string} imei
 * @returns {boolean}
 */
export function isValidLuhn(imei) {
  if (!/^\d{15}$/.test(imei)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 15; i += 1) {
    let digit = Number(imei[i]);
    // Pada algoritma Luhn dari kanan ke kiri, indeks 1, 3, 5, ..., 13 dari kiri (untuk 15 digit) digandakan
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }

  return sum % 10 === 0;
}

/**
 * Memvalidasi seluruh daftar unit dan kelompok produk.
 *
 * @param {Array<{
 *   id: string,
 *   groupId?: number|null,
 *   imei: string,
 *   productName: string,
 *   expectedPcs?: number|null,
 *   productIssues?: string[],
 *   hasOcrCharIssue?: boolean
 * }>} units
 * @param {Array<{
 *   groupId: number,
 *   productName: string,
 *   expectedPcs: number|null,
 *   productIssues: string[]
 * }>} [groups=[]]
 * @returns {{
 *   validatedUnits: Array<any>,
 *   globalWarnings: string[],
 *   stats: { totalImei: number, validImei: number, totalProductTypes: number }
 * }}
 */
export function validateUnits(units, groups = []) {
  const imeiFrequency = new Map();
  for (const unit of units) {
    const clean = String(unit.imei || '').trim();
    if (clean) {
      imeiFrequency.set(clean, (imeiFrequency.get(clean) || 0) + 1);
    }
  }

  // Hitung jumlah IMEI per groupId saat ini (berdasarkan state tabel terbaru)
  const groupUnitCounts = new Map();
  for (const unit of units) {
    if (unit.groupId != null) {
      groupUnitCounts.set(unit.groupId, (groupUnitCounts.get(unit.groupId) || 0) + 1);
    }
  }

  const globalWarnings = [];
  const duplicateSet = new Set();

  for (const [imei, count] of imeiFrequency.entries()) {
    if (count > 1) {
      duplicateSet.add(imei);
    }
  }

  if (duplicateSet.size > 0) {
    globalWarnings.push(
      `Ditemukan ${duplicateSet.size} nomor IMEI terduplikasi: ${Array.from(duplicateSet).join(', ')}.`
    );
  }

  // Periksa kesesuaian PCS per grup produk
  for (const group of groups) {
    const actualCount = groupUnitCounts.get(group.groupId) || 0;
    if (group.expectedPcs !== null && actualCount !== group.expectedPcs) {
      globalWarnings.push(
        `Jumlah IMEI tidak sesuai PCS untuk "${group.productName}": terdeteksi ${actualCount} IMEI, tertulis ${group.expectedPcs} PCS.`
      );
    } else if (actualCount === 0) {
      globalWarnings.push(
        `Tidak ada IMEI yang terdeteksi untuk produk "${group.productName}".`
      );
    }
  }

  let validImeiCount = 0;
  const distinctProducts = new Set();

  const validatedUnits = units.map((unit) => {
    const imei = String(unit.imei || '').trim();
    const productName = String(unit.productName || '').trim();
    const errors = [];
    const warnings = [];

    if (productName) {
      distinctProducts.add(productName);
    }

    // 1. Cek format digit & panjang 15 digit
    if (!imei) {
      errors.push('IMEI kosong');
    } else if (!/^\d+$/.test(imei)) {
      errors.push('IMEI mengandung karakter non-angka (kemungkinan salah baca OCR)');
    } else if (imei.length !== 15) {
      errors.push(`Panjang IMEI ${imei.length} digit (wajib 15 digit)`);
    } else if (!isValidLuhn(imei)) {
      errors.push('Checksum Luhn tidak valid');
    }

    // 2. Cek duplikasi
    if (imei && duplicateSet.has(imei)) {
      warnings.push('IMEI terduplikasi');
    }

    // 3. Cek kelengkapan nama produk
    if (!productName) {
      errors.push('Nama produk kosong');
    } else {
      if (Array.isArray(unit.productIssues) && unit.productIssues.length > 0) {
        warnings.push(...unit.productIssues);
      }
      if (!/\bIPHONE\b/i.test(productName)) {
        warnings.push('Nama produk tidak mengandung IPHONE');
      }
      if (!/\b(32GB|64GB|128GB|256GB|512GB|1TB)\b/i.test(productName)) {
        warnings.push('Kapasitas belum tercantum');
      }
    }

    let status = 'valid';
    let label = 'Valid';
    if (errors.length > 0) {
      status = 'error';
      label = 'Perlu Perbaikan';
    } else if (warnings.length > 0) {
      status = 'warning';
      label = 'Perlu Pemeriksaan';
    } else {
      validImeiCount += 1;
    }

    return {
      ...unit,
      validation: {
        status,
        label,
        messages: [...errors, ...warnings],
      },
    };
  });

  const errorCount = validatedUnits.filter((u) => u.validation.status === 'error').length;
  if (errorCount > 0) {
    globalWarnings.push(`${errorCount} baris memiliki IMEI atau data yang tidak valid. Periksa tabel sebelum menyalin.`);
  }

  return {
    validatedUnits,
    globalWarnings,
    stats: {
      totalImei: validatedUnits.length,
      validImei: validImeiCount,
      totalProductTypes: distinctProducts.size,
    },
  };
}
