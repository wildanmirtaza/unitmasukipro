/**
 * Main Application Controller — Unit Masuk iPro
 */

import { validateImageFile, preprocessImage, loadImageFromFile } from './imagePreprocessor.js';
import { runOCR, refineImeiCrops } from './ocrEngine.js';
import { extractUnitsFromText } from './imeiExtractor.js';
import { validateUnits, isValidLuhn } from './validator.js';
import { formatOutputText } from './outputFormatter.js';
import { UIRenderer } from './uiRenderer.js';

const ui = new UIRenderer();

const state = {
  file: null,
  previewUrl: null,
  groups: [],
  units: [],
  wifiOnly: false,
  manualCounter: 0,
};

function handleFileSelection(file) {
  const check = validateImageFile(file);
  if (!check.valid) {
    ui.showError(check.error);
    return;
  }

  if (state.previewUrl) {
    URL.revokeObjectURL(state.previewUrl);
  }

  state.file = file;
  state.previewUrl = URL.createObjectURL(file);
  ui.showPreview(file, state.previewUrl);
}

function removeSelectedFile() {
  if (state.previewUrl) {
    URL.revokeObjectURL(state.previewUrl);
  }
  state.file = null;
  state.previewUrl = null;
  ui.clearPreview();
}

function refreshAllViews({ rebuildTable = true } = {}) {
  const { validatedUnits, globalWarnings, stats } = validateUnits(state.units, state.groups);

  ui.renderStats(stats);
  ui.renderWarnings(globalWarnings);

  if (rebuildTable) {
    ui.renderTable(validatedUnits, {
      onEditImei: handleEditImei,
      onEditProduct: handleEditProduct,
      onDeleteRow: handleDeleteRow,
    });
  } else {
    syncRowStatusesInPlace(validatedUnits);
  }

  const output = formatOutputText(validatedUnits, state.wifiOnly);
  ui.renderOutput(output);
}

/**
 * Memperbarui badge status validasi & kelas baris tanpa menghancurkan fokus input yang sedang diketik.
 */
function syncRowStatusesInPlace(validatedUnits) {
  const rows = ui.els.resultsTbody.querySelectorAll('tr');
  validatedUnits.forEach((unit, idx) => {
    const tr = rows[idx];
    if (!tr) return;

    tr.className = '';
    if (unit.validation.status === 'error') tr.className = 'row-error';
    else if (unit.validation.status === 'warning') tr.className = 'row-warning';

    const tdStatus = tr.querySelector('.col-status');
    if (!tdStatus) return;

    tdStatus.innerHTML = '';
    const badge = document.createElement('span');
    badge.className = `badge badge-${unit.validation.status}`;
    badge.textContent = unit.validation.label;
    tdStatus.appendChild(badge);

    if (unit.validation.messages.length > 0) {
      const detail = document.createElement('span');
      detail.className = 'status-detail';
      detail.textContent = unit.validation.messages.join(' · ');
      tdStatus.appendChild(detail);
    }
  });
}

function handleEditImei(id, newValue) {
  const target = state.units.find((u) => u.id === id);
  if (!target) return;
  target.imei = newValue.trim();
  target.hasOcrCharIssue = false;
  refreshAllViews({ rebuildTable: false });
}

function handleEditProduct(id, newValue) {
  const target = state.units.find((u) => u.id === id);
  if (!target) return;
  target.productName = newValue;
  target.productIssues = [];
  refreshAllViews({ rebuildTable: false });
}

function handleDeleteRow(id) {
  state.units = state.units.filter((u) => u.id !== id);
  refreshAllViews({ rebuildTable: true });
}

function handleAddRow() {
  state.manualCounter += 1;
  state.units.push({
    id: `manual-${state.manualCounter}`,
    groupId: null,
    imei: '',
    productName: 'IPHONE ',
    expectedPcs: null,
    productIssues: [],
    hasOcrCharIssue: false,
  });
  refreshAllViews({ rebuildTable: true });

  // Fokuskan input IMEI pada baris baru
  const inputs = ui.els.resultsTbody.querySelectorAll('.col-imei input');
  const lastInput = inputs[inputs.length - 1];
  if (lastInput) lastInput.focus();
}

async function handleStartExtraction() {
  if (!state.file) {
    ui.showError('Pilih atau seret gambar nota terlebih dahulu.');
    return;
  }

  ui.clearError();
  ui.setExtractingState(true);

  try {
    const usePreprocess = ui.els.chkPreprocess.checked;
    ui.updateProgress('Menyiapkan gambar nota...', 0.05);
    const canvas = await preprocessImage(state.file, { enabled: usePreprocess });

    const { text, words } = await runOCR(canvas, ({ status, progress }) => {
      ui.updateProgress(status, progress);
    });

    ui.setRawOcrText(text);

    const { groups, units } = extractUnitsFromText(text);

    // Pass 2: Baca ulang khusus angka pada IMEI yang gagal validasi (misal 35 -> 365 / 36)
    const invalidTokens = units
      .filter((u) => !isValidLuhn(u.imei))
      .map((u) => u.imei);

    if (invalidTokens.length > 0 && words.length > 0) {
      let originalImg = null;
      try {
        originalImg = await loadImageFromFile(state.file);
      } catch {
        originalImg = null;
      }

      const refinedMap = await refineImeiCrops(
        originalImg,
        canvas,
        words,
        invalidTokens,
        ({ status, progress }) => {
          ui.updateProgress(status, progress);
        }
      );

      for (const unit of units) {
        if (!isValidLuhn(unit.imei) && refinedMap.has(unit.imei)) {
          const candidate = refinedMap.get(unit.imei);
          if (isValidLuhn(candidate) || (candidate.length === 15 && unit.imei.length !== 15)) {
            unit.imei = candidate;
            unit.hasOcrCharIssue = false;
          }
        }
      }
    }

    state.groups = groups;
    state.units = units;

    if (units.length === 0 && groups.length === 0) {
      ui.showError(
        'Teks berhasil dibaca, tetapi tidak ditemukan baris produk iPhone atau IMEI. Periksa "Lihat Teks OCR" atau tambah baris secara manual.'
      );
    } else {
      ui.showToast(`Ekstraksi selesai: ${units.length} IMEI terdeteksi.`);
    }

    refreshAllViews({ rebuildTable: true });
  } catch (err) {
    ui.showError(err?.message || 'Terjadi kesalahan saat memproses OCR.');
  } finally {
    ui.setExtractingState(false);
  }
}

async function handleCopyAll() {
  const text = ui.els.outputTextarea.value;
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    ui.showToast('Seluruh output berhasil disalin.');
  } catch {
    ui.els.outputTextarea.select();
    document.execCommand('copy');
    ui.showToast('Seluruh output berhasil disalin.');
  }
}

function handleDownloadTxt() {
  const text = ui.els.outputTextarea.value;
  if (!text) return;

  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;

  a.href = url;
  a.download = `unit-masuk-ipro-${stamp}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  ui.showToast('File TXT berhasil diunduh.');
}

function bindEvents() {
  const { els } = ui;

  els.btnUpload.addEventListener('click', (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });

  els.btnReplace.addEventListener('click', (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });

  els.btnRemove.addEventListener('click', (e) => {
    e.stopPropagation();
    removeSelectedFile();
  });

  els.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelection(file);
  });

  els.dropZone.addEventListener('click', () => {
    if (!state.file) els.fileInput.click();
  });

  els.dropZone.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !state.file) {
      e.preventDefault();
      els.fileInput.click();
    }
  });

  els.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropZone.classList.add('drag-over');
  });

  els.dropZone.addEventListener('dragleave', () => {
    els.dropZone.classList.remove('drag-over');
  });

  els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileSelection(file);
  });

  els.btnExtract.addEventListener('click', handleStartExtraction);

  els.chkWifiOnly.addEventListener('change', (e) => {
    state.wifiOnly = Boolean(e.target.checked);
    refreshAllViews({ rebuildTable: false });
  });

  els.btnAddRow.addEventListener('click', handleAddRow);
  els.btnToggleRaw.addEventListener('click', () => ui.toggleRawOcrDrawer());
  els.btnCopy.addEventListener('click', handleCopyAll);
  els.btnDownload.addEventListener('click', handleDownloadTxt);
}

bindEvents();
refreshAllViews({ rebuildTable: true });
