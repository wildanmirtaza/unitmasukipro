/**
 * Product Parser Module
 * Mengenali baris produk iPhone dari teks OCR dan mengonversinya ke format standar:
 * IPHONE [MODEL] [KAPASITAS] [WARNA] SECOND
 */

const KNOWN_COLORS = new Set([
  'RED',
  'CORAL',
  'YELLOW',
  'SILVER',
  'BLUE',
  'BLACK',
  'GREEN',
  'PURPLE',
  'PINK',
  'WHITE',
  'GOLD',
  'ORANGE',
  'TEAL',
  'ULTRAMARINE',
  'GRAPHITE',
  'MIDNIGHT',
  'STARLIGHT',
  'SPACE GRAY',
  'SPACE GREY',
  'ROSE GOLD',
  'JET BLACK',
  'MATTE BLACK',
  'PACIFIC BLUE',
  'SIERRA BLUE',
  'ALPINE GREEN',
  'DEEP PURPLE',
  'NATURAL TITANIUM',
  'BLUE TITANIUM',
  'WHITE TITANIUM',
  'BLACK TITANIUM',
  'DESERT TITANIUM',
  'PRODUCT RED',
]);

// Koreksi typo OCR umum khusus pada kata warna
const COLOR_OCR_FIXES = {
  REO: 'RED',
  R3D: 'RED',
  C0RAL: 'CORAL',
  CORAI: 'CORAL',
  YELL0W: 'YELLOW',
  SILV3R: 'SILVER',
  S1LVER: 'SILVER',
  SLIVER: 'SILVER',
  '8LUE': 'BLUE',
  BLVE: 'BLUE',
  '8LACK': 'BLACK',
  BLACX: 'BLACK',
  GR3EN: 'GREEN',
  GRE3N: 'GREEN',
  PURPL3: 'PURPLE',
  P1NK: 'PINK',
  WH1TE: 'WHITE',
  G0LD: 'GOLD',
  M1DNIGHT: 'MIDNIGHT',
};

const MODEL_OCR_FIXES = {
  X8: 'XR',
  '11': '11',
  '12': '12',
  '13': '13',
  '14': '14',
  '15': '15',
  '16': '16',
};

/**
 * Normalisasi teks nama produk yang sudah diedit pengguna atau hasil parsing.
 * - Huruf kapital
 * - BEKAS -> SECOND
 * - Hindari WIFI ONLY ganda
 * @param {string} rawName
 * @returns {string}
 */
export function normalizeProductName(rawName) {
  let text = String(rawName || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  // Ganti BEKAS (dan variasi OCR) menjadi SECOND
  text = text.replace(/\b(?:BEKAS|8EKAS|BEKA5|B3KAS)\b/g, 'SECOND');

  // Hilangkan WIFI ONLY ganda jika ada di nama produk
  let wifiCount = 0;
  text = text.replace(/\bWIFI\s+ONLY\b/g, () => {
    wifiCount += 1;
    return wifiCount === 1 ? 'WIFI ONLY' : '';
  });

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Mengekstrak jumlah PCS dari sebuah baris teks.
 * @param {string} line
 * @returns {number|null}
 */
export function extractPcsFromLine(line) {
  const upper = String(line || '').toUpperCase();
  const match = upper.match(/\b(\d{1,2})\s*(?:PCS|PC|UNIT)\b/);
  if (!match) return null;
  const qty = parseInt(match[1], 10);
  return Number.isFinite(qty) && qty > 0 ? qty : null;
}

/**
 * Memeriksa apakah sebuah baris kemungkinan merupakan baris produk iPhone.
 * @param {string} line
 * @returns {boolean}
 */
export function isProductLine(line) {
  const upper = String(line || '').toUpperCase();
  if (/\b(?:1|I|L)?PH[O0]N[E3]\b/.test(upper)) return true;
  if (/\bIPHONE\b/.test(upper)) return true;
  // Baris dengan kapasitas + BEKAS/SECOND tanpa kata IPHONE (fallback jika IPHONE terpotong OCR)
  if (/\b(32|64|128|256|512)\s*G[B8]|\b1\s*TB\b/.test(upper) && /\b(?:BEKAS|SECOND)\b/.test(upper)) {
    return true;
  }
  return false;
}

/**
 * Memparsing baris teks produk menjadi struktur standar.
 * @param {string} rawLine
 * @returns {{
 *   isProduct: boolean,
 *   formattedName: string,
 *   model: string,
 *   capacity: string,
 *   color: string,
 *   pcsCount: number|null,
 *   hasWifiOnly: boolean,
 *   needsReview: boolean,
 *   issues: string[],
 *   rawLine: string
 * }}
 */
export function parseProductLine(rawLine) {
  const original = String(rawLine || '').trim();
  if (!original || !isProductLine(original)) {
    return {
      isProduct: false,
      formattedName: '',
      model: '',
      capacity: '',
      color: '',
      pcsCount: null,
      hasWifiOnly: false,
      needsReview: false,
      issues: [],
      rawLine: original,
    };
  }

  let working = original.toUpperCase();

  // Ekstrak PCS sebelum dibersihkan
  const pcsCount = extractPcsFromLine(working);

  // Deteksi WIFI ONLY jika sudah tercantum di sumber
  const hasWifiOnly = /\bWIFI\s*ONLY\b/.test(working);
  working = working.replace(/\bWIFI\s*ONLY\b/g, ' ');

  // Hapus nomor urut di awal baris (misal "1.", "12.", "1)")
  working = working.replace(/^\s*\d{1,2}\s*[.)\-:]?\s*/, '');

  // Hapus keterangan jumlah (1 PCS, 2 PCS, dll)
  working = working.replace(/\b\d{1,2}\s*(?:PCS|PC|UNIT)\b/g, ' ');

  // Perbaiki typo OCR pada kata IPHONE
  working = working.replace(/\b(?:1|I|L)?\s*PH[O0]N[E3]\b/g, 'IPHONE');

  // Perbaiki typo OCR pada kapasitas: 64G8 -> 64GB, 128 GB -> 128GB
  working = working.replace(/\b(32|64|128|256|512)\s*[G6][B8]\b/g, '$1GB');
  working = working.replace(/\b(1)\s*[T7][B8]\b/g, '$1TB');

  // Perbaiki typo OCR pada BEKAS / SECOND
  working = working.replace(/\b(?:BEKAS|8EKAS|BEKA5|B3KAS|SEKOND|2ND)\b/g, 'SECOND');

  // Bersihkan karakter non-alfanumerik di pinggir
  working = working.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const issues = [];

  // Ekstrak Kapasitas
  const capMatch = working.match(/\b(32GB|64GB|128GB|256GB|512GB|1TB)\b/);
  const capacity = capMatch ? capMatch[1] : '';
  if (!capacity) {
    issues.push('Kapasitas tidak terbaca');
  }

  // Ekstrak Model (antara IPHONE dan kapasitas, atau setelah IPHONE)
  let model = '';
  if (capMatch) {
    const beforeCap = working.slice(0, capMatch.index).trim();
    model = beforeCap.replace(/^.*?\bIPHONE\b\s*/, '').trim();
  } else {
    const afterIphone = working.replace(/^.*?\bIPHONE\b\s*/, '').trim();
    const tokens = afterIphone.split(' ').filter((t) => t && t !== 'SECOND');
    model = tokens.slice(0, 2).join(' ');
  }

  if (MODEL_OCR_FIXES[model]) {
    model = MODEL_OCR_FIXES[model];
  }

  if (!model) {
    issues.push('Model iPhone tidak dikenali');
  }

  // Ekstrak Warna (antara kapasitas dan SECOND, atau setelah kapasitas)
  let color = '';
  if (capMatch) {
    const afterCap = working.slice(capMatch.index + capMatch[0].length).trim();
    const rawColorPart = afterCap.replace(/\bSECOND\b.*$/, '').trim();
    const colorTokens = rawColorPart
      .split(' ')
      .filter(Boolean)
      .map((tok) => COLOR_OCR_FIXES[tok] || tok);

    const candidateColor = colorTokens.join(' ').trim();
    if (candidateColor) {
      color = candidateColor;
      if (!KNOWN_COLORS.has(candidateColor)) {
        issues.push(`Warna "${candidateColor}" perlu diperiksa`);
      }
    } else {
      issues.push('Warna tidak terbaca');
    }
  } else {
    issues.push('Warna tidak terbaca karena kapasitas tidak ditemukan');
  }

  // Susun nama produk standar tanpa mengarang bagian yang tidak terbaca
  const parts = ['IPHONE'];
  if (model) parts.push(model);
  if (capacity) parts.push(capacity);
  if (color) parts.push(color);
  parts.push('SECOND');
  if (hasWifiOnly) parts.push('WIFI ONLY');

  const formattedName = parts.join(' ').replace(/\s+/g, ' ').trim();

  return {
    isProduct: true,
    formattedName,
    model,
    capacity,
    color,
    pcsCount,
    hasWifiOnly,
    needsReview: issues.length > 0,
    issues,
    rawLine: original,
  };
}
