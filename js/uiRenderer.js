/**
 * UI Renderer Module
 * Merender tabel hasil ekstraksi, statistik, peringatan, progres OCR, dan output.
 */

export class UIRenderer {
  constructor() {
    this.els = {
      dropZone: document.getElementById('drop-zone'),
      fileInput: document.getElementById('file-input'),
      uploadPlaceholder: document.getElementById('upload-placeholder'),
      previewContainer: document.getElementById('preview-container'),
      imagePreview: document.getElementById('image-preview'),
      fileName: document.getElementById('file-name'),
      fileSize: document.getElementById('file-size'),
      btnUpload: document.getElementById('btn-upload'),
      btnReplace: document.getElementById('btn-replace'),
      btnRemove: document.getElementById('btn-remove'),
      chkPreprocess: document.getElementById('chk-preprocess'),
      btnExtract: document.getElementById('btn-extract'),
      ocrProgressWrap: document.getElementById('ocr-progress-wrap'),
      ocrStatusText: document.getElementById('ocr-status-text'),
      ocrProgressPct: document.getElementById('ocr-progress-pct'),
      ocrProgressBar: document.getElementById('ocr-progress-bar'),
      errorBanner: document.getElementById('error-banner'),
      warningBanner: document.getElementById('warning-banner'),
      statTotalImei: document.getElementById('stat-total-imei'),
      statValidImei: document.getElementById('stat-valid-imei'),
      statTotalProducts: document.getElementById('stat-total-products'),
      chkWifiOnly: document.getElementById('chk-wifi-only'),
      btnToggleRaw: document.getElementById('btn-toggle-raw'),
      rawOcrDrawer: document.getElementById('raw-ocr-drawer'),
      rawOcrText: document.getElementById('raw-ocr-text'),
      btnAddRow: document.getElementById('btn-add-row'),
      resultsTbody: document.getElementById('results-tbody'),
      outputTextarea: document.getElementById('output-textarea'),
      btnCopy: document.getElementById('btn-copy'),
      btnDownload: document.getElementById('btn-download'),
      toast: document.getElementById('toast'),
    };
    this._toastTimer = null;
  }

  formatFileSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  showPreview(file, objectUrl) {
    this.els.imagePreview.src = objectUrl;
    this.els.fileName.textContent = file.name;
    this.els.fileSize.textContent = this.formatFileSize(file.size);
    this.els.uploadPlaceholder.classList.add('hidden');
    this.els.previewContainer.classList.remove('hidden');
    this.els.btnExtract.disabled = false;
    this.clearError();
  }

  clearPreview() {
    this.els.imagePreview.removeAttribute('src');
    this.els.fileInput.value = '';
    this.els.previewContainer.classList.add('hidden');
    this.els.uploadPlaceholder.classList.remove('hidden');
    this.els.btnExtract.disabled = true;
    this.clearError();
  }

  setExtractingState(isRunning) {
    this.els.btnExtract.disabled = isRunning;
    this.els.btnReplace.disabled = isRunning;
    this.els.btnRemove.disabled = isRunning;
    if (isRunning) {
      this.els.ocrProgressWrap.classList.remove('hidden');
      this.updateProgress('Menyiapkan mesin OCR...', 0);
    } else {
      this.els.ocrProgressWrap.classList.add('hidden');
    }
  }

  updateProgress(status, progress) {
    const pct = Math.max(0, Math.min(100, Math.round((progress || 0) * 100)));
    this.els.ocrStatusText.textContent = status;
    this.els.ocrProgressPct.textContent = `${pct}%`;
    this.els.ocrProgressBar.style.width = `${pct}%`;
  }

  showError(message) {
    this.els.errorBanner.textContent = message;
    this.els.errorBanner.classList.remove('hidden');
  }

  clearError() {
    this.els.errorBanner.textContent = '';
    this.els.errorBanner.classList.add('hidden');
  }

  setRawOcrText(text) {
    if (text && text.trim()) {
      this.els.rawOcrText.textContent = text;
      this.els.btnToggleRaw.classList.remove('hidden');
    } else {
      this.els.rawOcrText.textContent = '';
      this.els.btnToggleRaw.classList.add('hidden');
      this.els.rawOcrDrawer.classList.add('hidden');
    }
  }

  toggleRawOcrDrawer() {
    const isHidden = this.els.rawOcrDrawer.classList.toggle('hidden');
    this.els.btnToggleRaw.textContent = isHidden ? 'Lihat Teks OCR' : 'Tutup Teks OCR';
  }

  renderStats(stats) {
    this.els.statTotalImei.textContent = String(stats.totalImei);
    this.els.statValidImei.textContent = String(stats.validImei);
    this.els.statTotalProducts.textContent = String(stats.totalProductTypes);
  }

  renderWarnings(warnings) {
    const banner = this.els.warningBanner;
    if (!warnings || warnings.length === 0) {
      banner.innerHTML = '';
      banner.classList.add('hidden');
      return;
    }

    const title = document.createElement('strong');
    title.textContent = 'Peringatan Validasi:';

    const list = document.createElement('ul');
    for (const msg of warnings) {
      const li = document.createElement('li');
      li.textContent = msg;
      list.appendChild(li);
    }

    banner.innerHTML = '';
    banner.appendChild(title);
    banner.appendChild(list);
    banner.classList.remove('hidden');
  }

  renderTable(validatedUnits, handlers) {
    const tbody = this.els.resultsTbody;
    tbody.innerHTML = '';

    if (!validatedUnits || validatedUnits.length === 0) {
      const tr = document.createElement('tr');
      tr.className = 'empty-row';
      tr.innerHTML =
        '<td colspan="5">Belum ada data. Unggah foto nota dan klik <strong>Mulai Ekstraksi</strong>.</td>';
      tbody.appendChild(tr);
      return;
    }

    validatedUnits.forEach((unit, index) => {
      const tr = document.createElement('tr');
      if (unit.validation.status === 'error') {
        tr.className = 'row-error';
      } else if (unit.validation.status === 'warning') {
        tr.className = 'row-warning';
      }

      // 1. Nomor urut
      const tdNo = document.createElement('td');
      tdNo.className = 'col-no';
      tdNo.textContent = String(index + 1);

      // 2. IMEI (editable)
      const tdImei = document.createElement('td');
      tdImei.className = 'col-imei';
      const inputImei = document.createElement('input');
      inputImei.type = 'text';
      inputImei.className = 'cell-input cell-input-mono';
      inputImei.value = unit.imei;
      inputImei.placeholder = '15 digit IMEI';
      inputImei.setAttribute('aria-label', `IMEI baris ${index + 1}`);
      inputImei.addEventListener('input', (e) => {
        handlers.onEditImei(unit.id, e.target.value);
      });
      tdImei.appendChild(inputImei);

      // 3. Nama Produk (editable)
      const tdProduct = document.createElement('td');
      tdProduct.className = 'col-product';
      const inputProduct = document.createElement('input');
      inputProduct.type = 'text';
      inputProduct.className = 'cell-input';
      inputProduct.value = unit.productName;
      inputProduct.placeholder = 'IPHONE [MODEL] [KAPASITAS] [WARNA] SECOND';
      inputProduct.setAttribute('aria-label', `Nama produk baris ${index + 1}`);
      inputProduct.addEventListener('input', (e) => {
        handlers.onEditProduct(unit.id, e.target.value);
      });
      tdProduct.appendChild(inputProduct);

      // 4. Status Validasi
      const tdStatus = document.createElement('td');
      tdStatus.className = 'col-status';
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

      // 5. Hapus baris
      const tdAction = document.createElement('td');
      tdAction.className = 'col-action';
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-icon-del';
      btnDel.title = 'Hapus baris';
      btnDel.setAttribute('aria-label', `Hapus baris ${index + 1}`);
      btnDel.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
      btnDel.addEventListener('click', () => {
        handlers.onDeleteRow(unit.id);
      });
      tdAction.appendChild(btnDel);

      tr.append(tdNo, tdImei, tdProduct, tdStatus, tdAction);
      tbody.appendChild(tr);
    });
  }

  renderOutput(text) {
    this.els.outputTextarea.value = text;
    const hasContent = Boolean(text && text.trim().length > 0);
    this.els.btnCopy.disabled = !hasContent;
    this.els.btnDownload.disabled = !hasContent;
  }

  showToast(message) {
    const toast = this.els.toast;
    toast.textContent = message;
    toast.classList.remove('hidden');
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
    }
    this._toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 2600);
  }
}
