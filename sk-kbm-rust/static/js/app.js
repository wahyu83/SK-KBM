(function () {
  'use strict';

  const $ = function (selector, root) {
    return (root || document).querySelector(selector);
  };
  const $$ = function (selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  };

  function toast(message, kind) {
    const type = kind === 'danger' || kind === 'warning' || kind === 'info' ? kind : 'success';
    let region = document.getElementById('toast-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'toast-region';
      region.className = 'toast-region';
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    const node = document.createElement('div');
    node.className = 'toast toast-' + type;
    node.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    const label = document.createElement('div');
    label.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Tutup notifikasi');
    close.textContent = '×';
    node.appendChild(label);
    node.appendChild(close);
    region.appendChild(node);
    requestAnimationFrame(function () { node.classList.add('is-in'); });
    const remove = function () {
      node.classList.remove('is-in');
      window.setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 190);
    };
    close.addEventListener('click', remove);
    window.setTimeout(remove, 5200);
  }

  function confirmDialog(options) {
    options = options || {};
    const dialog = document.createElement('dialog');
    dialog.className = 'modal modal-sm';
    const head = document.createElement('div');
    head.className = 'modal-head';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.textContent = options.title || 'Konfirmasi';
    head.appendChild(title);
    if (options.message) {
      const sub = document.createElement('p');
      sub.className = 'modal-sub';
      sub.textContent = options.message;
      head.appendChild(sub);
    }
    const foot = document.createElement('div');
    foot.className = 'modal-foot';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = options.cancelLabel || 'Batal';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn ' + (options.tone === 'danger' ? 'btn-danger' : 'btn-primary');
    confirm.textContent = options.confirmLabel || 'Lanjutkan';
    foot.appendChild(cancel);
    foot.appendChild(confirm);
    dialog.appendChild(head);
    dialog.appendChild(foot);
    document.body.appendChild(dialog);
    return new Promise(function (resolve) {
      let finished = false;
      function finish(result) {
        if (finished) return;
        finished = true;
        dialog.close();
        window.setTimeout(function () {
          if (dialog.parentNode) dialog.parentNode.removeChild(dialog);
        }, 0);
        resolve(result);
      }
      confirm.addEventListener('click', function () { finish(true); });
      cancel.addEventListener('click', function () { finish(false); });
      dialog.addEventListener('cancel', function (event) {
        event.preventDefault();
        finish(false);
      });
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) finish(false);
      });
      dialog.showModal();
      confirm.focus();
    });
  }

  function openModal(id) {
    const dialog = document.getElementById(id);
    if (dialog && !dialog.open) dialog.showModal();
  }

  function closeModal(id) {
    const dialog = document.getElementById(id);
    if (dialog && dialog.open) dialog.close();
  }

  function fillGuru(button) {
    const form = document.getElementById('guru-form');
    if (!form) return;
    const isEdit = button.hasAttribute('data-edit-guru');
    const title = document.getElementById('guru-modal-title');
    const idInput = document.getElementById('guru-id');
    if (isEdit) {
      form.elements.mode.value = 'edit';
      title.textContent = 'Edit guru';
      idInput.value = button.dataset.guruId || '';
      idInput.readOnly = true;
      form.elements.nip.value = button.dataset.nip || '';
      form.elements.nama.value = button.dataset.nama || '';
      form.elements.jabatan.value = button.dataset.jabatan || '';
      form.elements.pangkat_golongan.value = button.dataset.pangkat || '';
      form.elements.max_jam.value = button.dataset.maxJam || '24';
      form.elements.aktif.checked = button.dataset.aktif === '1';
    } else {
      form.elements.mode.value = 'create';
      title.textContent = 'Tambah guru';
      idInput.value = button.dataset.nextId || '';
      idInput.readOnly = false;
      form.elements.nip.value = '';
      form.elements.nama.value = '';
      form.elements.jabatan.value = '';
      form.elements.pangkat_golongan.value = '';
      form.elements.max_jam.value = '24';
      form.elements.aktif.checked = true;
    }
  }

  function fillReferensi(button) {
    const form = document.getElementById('referensi-form');
    if (!form) return;
    const isEdit = button.hasAttribute('data-edit-ref');
    const kind = button.dataset.kind || 'kelas';
    const label = kind === 'mapel' ? 'mata pelajaran' : 'kelas';
    const title = document.getElementById('ref-title');
    document.getElementById('ref-kind').value = kind;
    document.getElementById('ref-mode').value = isEdit ? 'edit' : 'create';
    document.getElementById('ref-original').value = isEdit ? (button.dataset.original || '') : '';
    const input = document.getElementById('ref-nama');
    input.value = isEdit ? (button.dataset.nama || '') : '';
    input.maxLength = kind === 'mapel' ? 80 : 60;
    title.textContent = (isEdit ? 'Edit ' : 'Tambah ') + label;
  }

  function fillPenugasan(button) {
    const form = document.getElementById('pen-form');
    if (!form) return;
    const isEdit = button.hasAttribute('data-edit-pen');
    const title = document.getElementById('pen-modal-title');
    if (isEdit) {
      document.getElementById('pen-mode').value = 'edit';
      title.textContent = 'Edit penugasan';
      document.getElementById('pen-id').value = button.dataset.id || '';
      document.getElementById('pen-guru').value = button.dataset.guruId || '';
      document.getElementById('pen-mapel').value = button.dataset.mapel || '';
      document.getElementById('pen-kelas').value = button.dataset.kelas || '';
      document.getElementById('pen-jp').value = button.dataset.jp || '2';
      document.getElementById('pen-tugas').value = button.dataset.tugasTambahan || '';
      document.getElementById('pen-ta-input').value = button.dataset.tahunAjaran || '';
      document.getElementById('pen-semester-input').value = button.dataset.semester || '1';
      document.getElementById('pen-catatan').value = button.dataset.catatan || '';
    } else {
      document.getElementById('pen-mode').value = 'create';
      title.textContent = 'Tambah penugasan';
      document.getElementById('pen-id').value = '';
      document.getElementById('pen-guru').value = '';
      document.getElementById('pen-mapel').value = '';
      document.getElementById('pen-kelas').value = '';
      document.getElementById('pen-jp').value = '2';
      document.getElementById('pen-tugas').value = '';
      document.getElementById('pen-ta-input').value = button.dataset.ta || '';
      document.getElementById('pen-semester-input').value = button.dataset.sem || '1';
      document.getElementById('pen-catatan').value = '';
    }
  }

  function formatFileSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(0) + ' KB';
    return (size / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function initUpload() {
    const fileInput = document.getElementById('upload-file');
    const chipWrap = document.getElementById('file-chip-wrap');
    const draftSelect = document.getElementById('upload-draft');
    const dropzone = document.getElementById('dropzone');
    if (draftSelect) {
      draftSelect.addEventListener('change', function () {
        const option = draftSelect.options[draftSelect.selectedIndex];
        if (!option || !option.value) return;
        const set = function (id, value) {
          const field = document.getElementById(id);
          if (field && value) field.value = value;
        };
        set('upload-nomor', option.dataset.nomor);
        set('upload-ta', option.dataset.ta);
        set('upload-semester', option.dataset.semester);
        set('upload-jenis', option.dataset.jenis);
        set('upload-tanggal', option.dataset.tanggal);
      });
    }
    if (!fileInput || !chipWrap) return;
    function renderChip() {
      chipWrap.innerHTML = '';
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const chip = document.createElement('div');
      chip.className = 'file-chip';
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = file.name;
      const size = document.createElement('span');
      size.className = 'file-size';
      size.textContent = formatFileSize(file.size);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Hapus file');
      remove.textContent = '×';
      remove.addEventListener('click', function () {
        fileInput.value = '';
        renderChip();
      });
      chip.appendChild(name);
      chip.appendChild(size);
      chip.appendChild(remove);
      chipWrap.appendChild(chip);
    }
    fileInput.addEventListener('change', renderChip);
    if (dropzone) {
      ['dragenter', 'dragover'].forEach(function (evt) {
        dropzone.addEventListener(evt, function (event) {
          event.preventDefault();
          dropzone.classList.add('is-dragover');
        });
      });
      ['dragleave', 'drop'].forEach(function (evt) {
        dropzone.addEventListener(evt, function (event) {
          event.preventDefault();
          dropzone.classList.remove('is-dragover');
        });
      });
      dropzone.addEventListener('drop', function (event) {
        const files = event.dataTransfer && event.dataTransfer.files;
        if (!files || !files.length) return;
        try {
          const dt = new DataTransfer();
          dt.items.add(files[0]);
          fileInput.files = dt.files;
        } catch (_err) {
          return;
        }
        renderChip();
      });
    }
  }

  function initPasswordPage() {
    const select = document.getElementById('password-target');
    if (!select) return;
    const oldField = document.getElementById('old-field');
    const oldInput = document.getElementById('password-lama');
    const hint = document.getElementById('old-field-hint');
    function sync() {
      const selfEmail = (select.dataset.selfEmail || '').toLowerCase();
      const isSelf = select.value.toLowerCase() === selfEmail;
      if (oldField) oldField.hidden = !isSelf;
      if (oldInput) oldInput.required = isSelf;
      if (hint) {
        hint.textContent = isSelf
          ? 'Wajib diisi saat mengubah password sendiri.'
          : 'Admin tidak perlu password lama saat mengubah password pengguna lain.';
      }
    }
    select.addEventListener('change', sync);
    sync();
  }

  function initModalEvents() {
    $$('[data-open-modal]').forEach(function (button) {
      button.addEventListener('click', function () {
        const id = button.dataset.openModal;
        if (button.hasAttribute('data-new-guru') || button.hasAttribute('data-edit-guru')) fillGuru(button);
        if (button.hasAttribute('data-new-ref') || button.hasAttribute('data-edit-ref')) fillReferensi(button);
        if (button.hasAttribute('data-new-pen') || button.hasAttribute('data-edit-pen')) fillPenugasan(button);
        openModal(id);
      });
    });
    $$('[data-close-modal]').forEach(function (button) {
      button.addEventListener('click', function () {
        closeModal(button.dataset.closeModal);
      });
    });
    $$('dialog.modal').forEach(function (dialog) {
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) dialog.close();
      });
    });
  }

  function initConfirmForms() {
    $$('form[data-confirm]').forEach(function (form) {
      form.addEventListener('submit', function (event) {
        if (form.dataset.confirmed === '1') return;
        event.preventDefault();
        confirmDialog({
          title: form.dataset.confirm || 'Konfirmasi',
          message: form.dataset.confirmMessage || '',
          confirmLabel: form.dataset.confirmLabel || 'Lanjutkan',
          cancelLabel: 'Batal',
          tone: form.dataset.confirmTone || 'primary'
        }).then(function (confirmed) {
          if (!confirmed) return;
          form.dataset.confirmed = '1';
          form.submit();
        });
      });
    });
  }

  function initAutoSubmit() {
    $$('[data-auto-submit]').forEach(function (node) {
      node.addEventListener('change', function () {
        const form = node.closest('form');
        if (form) form.submit();
      });
    });
  }

  function initTableSearch() {
    $$('[data-table-search]').forEach(function (input) {
      const table = document.getElementById(input.dataset.tableSearch);
      if (!table) return;
      input.addEventListener('input', function () {
        const query = input.value.trim().toLowerCase();
        $$('tbody tr', table).forEach(function (row) {
          const haystack = (row.dataset.search || row.textContent || '').toLowerCase();
          row.hidden = query !== '' && haystack.indexOf(query) === -1;
        });
      });
    });
  }

  function initMenu() {
    const sidebar = document.getElementById('sidebar');
    const scrim = document.getElementById('sidebar-scrim');
    const toggle = $('[data-menu-toggle]');
    function closeMenu() {
      if (sidebar) sidebar.classList.remove('is-open');
      if (scrim) {
        scrim.classList.remove('is-open');
        window.setTimeout(function () {
          if (!scrim.classList.contains('is-open')) scrim.hidden = true;
        }, 210);
      }
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
    function openMenu() {
      if (sidebar) sidebar.classList.add('is-open');
      if (scrim) {
        scrim.hidden = false;
        requestAnimationFrame(function () { scrim.classList.add('is-open'); });
      }
      if (toggle) toggle.setAttribute('aria-expanded', 'true');
    }
    if (toggle) {
      toggle.addEventListener('click', function () {
        if (sidebar && sidebar.classList.contains('is-open')) closeMenu();
        else openMenu();
      });
    }
    $$('[data-menu-close]').forEach(function (node) {
      node.addEventListener('click', closeMenu);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeMenu();
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth >= 1024) closeMenu();
    });
  }

  function initPasswordToggle() {
    const toggle = document.getElementById('toggle-password');
    const input = document.getElementById('password');
    if (!toggle || !input) return;
    toggle.addEventListener('click', function () {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      toggle.setAttribute('aria-pressed', String(!showing));
      toggle.setAttribute('aria-label', showing ? 'Tampilkan password' : 'Sembunyikan password');
    });
  }

  function initFlash() {
    const data = document.getElementById('flash-data');
    if (data && data.dataset.message) {
      toast(data.dataset.message, data.dataset.kind);
      document.cookie = 'sk_flash=; Max-Age=0; path=/';
    }
  }

  function initBulkPenugasan() {
    const form = document.getElementById('pen-bulk-form');
    if (!form) return;
    const boxes = $$('[data-bulk-kelas]', form);
    const newInput = document.getElementById('pen-bulk-kelas-baru');
    const counter = document.getElementById('pen-bulk-kelas-count');
    const toggle = document.getElementById('pen-bulk-toggle-all');

    function collect() {
      const seen = {};
      const list = [];
      function add(raw) {
        const name = String(raw || '').trim();
        if (!name) return;
        const key = name.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        list.push(name);
      }
      boxes.forEach(function (box) {
        if (box.checked) add(box.value);
      });
      if (newInput) {
        newInput.value.split(/[\n,;]+/).forEach(add);
      }
      if (counter) {
        counter.textContent = list.length ? list.length + ' kelas dipilih' : 'Belum ada kelas dipilih';
      }
      return list;
    }

    boxes.forEach(function (box) {
      box.addEventListener('change', function () {
        if (toggle) toggle.textContent = boxes.some(function (b) { return !b.checked; }) ? 'Pilih semua' : 'Kosongkan pilihan';
        collect();
      });
    });
    if (newInput) newInput.addEventListener('input', collect);
    if (toggle) {
      toggle.addEventListener('click', function () {
        const checkAll = boxes.some(function (b) { return !b.checked; });
        boxes.forEach(function (b) { b.checked = checkAll; });
        toggle.textContent = checkAll ? 'Kosongkan pilihan' : 'Pilih semua';
        collect();
      });
    }
    form.addEventListener('submit', function (event) {
      const list = collect();
      if (!list.length) {
        event.preventDefault();
        toast('Pilih minimal satu kelas.', 'danger');
      }
    });
    collect();
  }

  document.addEventListener('DOMContentLoaded', function () {
    initFlash();
    initModalEvents();
    initBulkPenugasan();
    initConfirmForms();
    initAutoSubmit();
    initTableSearch();
    initUpload();
    initPasswordPage();
    initPasswordToggle();
    initMenu();
  });
})();
