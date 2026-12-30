(() => {
  const DEFAULTS = {
    text: { mhd: 'MHD 12/2027', lot: 'LH61762', name: 'Akazien-\nBlütenhonig', weight: '500g' },
    size: { width: 2851, height: 1000, batch: 812.694, printHeight: 3.8 },
  };

  // Grenzen je Feld. Zu langer Text wird bis minScale verkleinert, danach nicht mehr angenommen.
  const SLOTS = {
    mhd: { label: 'Haltbarkeit', max: 24, lines: 1, minScale: 0.6 },
    lot: { label: 'Losnummer', max: 24, lines: 1, minScale: 0.6 },
    name: { label: 'Sorte', max: 60, lines: 3, minScale: 0.6 },
    weight: { label: 'Füllmenge', max: 12, lines: 1, minScale: 0.6 },
  };
  const LIMITS = {
    width: [2400, 3300],
    height: [900, 1200],
    batch: [650, 1000],
    printHeight: [2, 10], // cm, zusätzlich begrenzt durch die Seitenbreite
  };
  const PAGE_WIDTH = 21; // cm, A4 hoch
  const STORAGE_KEY = 'honigetikett';

  const $ = (sel) => document.querySelector(sel);
  const label = $('#label');
  const batch = label.querySelector('.batch');
  const viewport = $('#viewport');
  const slotEls = Object.fromEntries([...label.querySelectorAll('.slot')].map((el) => [el.dataset.slot, el]));
  const fieldEls = Object.fromEntries([...document.querySelectorAll('[data-field]')].map((el) => [el.dataset.field, el]));
  const sizeEls = [...document.querySelectorAll('input[data-size]')];

  let state = load();

  function load() {
    const fresh = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      for (const key in fresh.text) {
        if (typeof saved?.text?.[key] === 'string') fresh.text[key] = clean(key, saved.text[key]);
      }
      for (const key in fresh.size) {
        if (Number.isFinite(saved?.size?.[key])) fresh.size[key] = clamp(key, saved.size[key]);
      }
      fresh.size.printHeight = Math.min(fresh.size.printHeight, maxPrintHeight(fresh.size));
    } catch { /* kein oder unlesbarer Speicher: Vorgabe verwenden */ }
    return fresh;
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* privat: nicht speichern */ }
  }

  function clamp(key, value) {
    const [min, max] = LIMITS[key];
    return Math.min(max, Math.max(min, value));
  }
  /** Größte Höhe in cm, bei der das Etikett noch auf die Seitenbreite passt. */
  function maxPrintHeight({ width, height }) {
    return Math.min(LIMITS.printHeight[1], Math.floor(PAGE_WIDTH * height / width * 10) / 10);
  }
  /** Pixelmaße ganzzahlig, Druckhöhe in Millimeterschritten. */
  function roundSize(key, value) {
    return key === 'printHeight' ? Math.round(value * 10) / 10 : Math.round(value);
  }
  function clean(key, value) {
    const { lines, max } = SLOTS[key];
    let text = value.replace(/\r\n?/g, '\n').replace(/[\t\u00a0]/g, ' ');
    text = lines === 1 ? text.replace(/\n+/g, ' ') : text;
    return text.slice(0, max);
  }

  /* ---------- Layout ---------- */

  function setText(el, text) {
    // Ein Umbruch am Ende braucht einen zweiten, damit der Browser die leere Zeile zeigt.
    const shown = text.endsWith('\n') ? text + '\n' : text;
    // Browser lassen beim Leeren ein <br> stehen, dann greift :empty für den Platzhalter nicht.
    const plain = el.childNodes.length === (shown ? 1 : 0);
    if (el.textContent !== shown || !plain) el.textContent = shown;
  }

  function fitsAt(key, scale) {
    const el = slotEls[key];
    el.style.setProperty('--fs', `calc(var(--base) * ${scale})`);
    if (el.scrollWidth > el.clientWidth) return false;
    if (SLOTS[key].lines === 1) return true;
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
    if (Math.round(el.scrollHeight / lineHeight) > SLOTS[key].lines && state.text[key]) return false;
    return batch.scrollHeight <= batch.clientHeight;
  }

  /** Größte Schrift, die in das Feld passt. null, wenn auch die kleinste nicht reicht. */
  function fit(key) {
    const { minScale } = SLOTS[key];
    for (let percent = 100; percent >= minScale * 100; percent--) {
      if (fitsAt(key, percent / 100)) return percent / 100;
    }
    return null;
  }

  function layout() {
    label.style.setProperty('--label-w', `${state.size.width}px`);
    label.style.setProperty('--label-h', `${state.size.height}px`);
    label.style.setProperty('--batch-w', `${state.size.batch}px`);
    for (const key in SLOTS) setText(slotEls[key], state.text[key]);
    const scales = {};
    for (const key in SLOTS) scales[key] = fit(key);
    return scales;
  }

  /** Übernimmt eine Änderung nur, wenn danach alle Texte Platz haben. */
  function change(patch) {
    const before = state;
    state = { text: { ...state.text, ...patch.text }, size: { ...state.size, ...patch.size } };
    state.size.printHeight = Math.min(state.size.printHeight, maxPrintHeight(state.size));
    let scales = layout();
    const blocked = Object.keys(scales).find((key) => scales[key] === null);
    if (blocked) {
      state = before;
      scales = layout();
    } else {
      save();
    }
    syncControls();
    zoomToFit();
    showFit(scales, blocked, patch);
    return !blocked;
  }

  function zoomToFit() {
    const zoom = viewport.clientWidth / state.size.width;
    viewport.style.height = `${state.size.height * zoom}px`;
    viewport.style.setProperty('--zoom', zoom);
    label.style.transform = `scale(${zoom})`;
    growField(fieldEls.name);
  }

  /** Mehrzeiliges Eingabefeld so hoch wie sein Text. */
  function growField(el) {
    el.style.minHeight = '0';
    el.style.height = '0';
    const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = '';
    el.style.minHeight = `${height}px`;
  }

  /* ---------- Anzeige ---------- */

  function showFit(scales, blocked, patch) {
    const note = $('#fitNote');
    note.classList.toggle('warn', Boolean(blocked));
    if (blocked) {
      note.textContent = patch.size
        ? `Kleiner geht es nicht: „${SLOTS[blocked].label}“ hätte keinen Platz mehr.`
        : `„${SLOTS[blocked].label}“ ist voll. ${SLOTS[blocked].lines > 1
          ? `Lange Wörter mit Bindestrich und Enter trennen, höchstens ${SLOTS[blocked].lines} Zeilen.`
          : 'Mehr Text passt nicht in das Feld.'}`;
      return;
    }
    const shrunk = Object.keys(scales).filter((key) => scales[key] < 1);
    note.textContent = shrunk.length
      ? `Schrift verkleinert, damit der Text passt: ${shrunk.map((key) => `${SLOTS[key].label} ${Math.round(scales[key] * 100)} %`).join(', ')}`
      : 'Text direkt am Etikett anklicken oder darunter eingeben.';
  }

  function hintFor(key, text) {
    if (!text.trim()) return 'Leer. Das Feld bleibt am Etikett frei.';
    if (key === 'mhd') {
      const date = text.match(/(?:(\d{1,2})\.)?(\d{1,2})[./](\d{4})\b/);
      if (!date) return 'Datum als MM/JJJJ oder TT.MM.JJJJ angeben.';
      const [, day, month, year] = date.map(Number);
      const lastDay = new Date(year, month, 0).getDate();
      if (month < 1 || month > 12 || (date[1] && (day < 1 || day > lastDay))) return 'Dieses Datum gibt es nicht.';
    }
    if (key === 'weight' && !/\d\s*(g|kg)\b/i.test(text)) return 'Menge mit Einheit angeben, z. B. 500g.';
    return '';
  }

  function syncControls() {
    for (const key in fieldEls) {
      if (fieldEls[key].value !== state.text[key]) fieldEls[key].value = state.text[key];
      $(`#h-${key}`).textContent = hintFor(key, state.text[key]);
    }
    for (const el of sizeEls) {
      const key = el.dataset.size;
      if (key === 'printHeight') el.max = maxPrintHeight(state.size);
      const value = String(roundSize(key, state.size[key]));
      if (el !== document.activeElement || el.type === 'range') el.value = value;
      if (el.type === 'range') el.style.setProperty('--fill', `${(el.value - el.min) / (el.max - el.min) * 100}%`);
    }
    const { width, height, printHeight } = state.size;
    for (const option of $('#scale').options) {
      option.textContent = `${width * option.value} × ${height * option.value} px${option.value === '1' ? ' (Original)' : ' (doppelt)'}`;
    }
    const cm = (n) => n.toLocaleString('de-AT', { maximumFractionDigits: 1 });
    $('#printNote').textContent = `Gedruckt ${cm(printHeight)} cm hoch und ${cm(printHeight * width / height)} cm breit, ganz oben auf weißem A4 hoch.`;
  }

  /* ---------- Eingabe ---------- */

  function caretOffset(el) {
    const sel = getSelection();
    if (!sel.rangeCount || !el.contains(sel.focusNode)) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setEnd(sel.focusNode, sel.focusOffset);
    return range.toString().length;
  }
  function placeCaret(el, offset) {
    const node = el.firstChild;
    if (!node) { getSelection().collapse(el, 0); return; }
    getSelection().collapse(node, Math.min(offset, node.length));
  }

  /** Text aus einem bearbeitbaren Feld, inklusive <br>, das manche Browser einfügen. */
  function readSlot(el) {
    let text = '';
    for (const node of el.childNodes) text += node.nodeName === 'BR' ? '\n' : node.textContent;
    return text.endsWith('\n') ? text.slice(0, -1) : text;
  }

  for (const [key, el] of Object.entries(slotEls)) {
    const { label: name, lines } = SLOTS[key];
    el.contentEditable = 'plaintext-only';
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.spellcheck = false;
    el.dataset.placeholder = name;
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', name);
    if (lines > 1) el.setAttribute('aria-multiline', 'true');

    let caretBefore = 0;
    el.addEventListener('beforeinput', () => { caretBefore = caretOffset(el) ?? 0; });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' || (event.key === 'Enter' && lines === 1)) {
        event.preventDefault();
        el.blur();
      }
    });
    const commit = () => {
      const caret = caretOffset(el) ?? 0;
      const raw = readSlot(el);
      const text = clean(key, raw);
      const tooLong = raw.length > SLOTS[key].max;
      const accepted = !tooLong && change({ text: { [key]: text } });
      if (tooLong) {
        setText(el, state.text[key]);
        showFit({}, key, {});
      }
      placeCaret(el, accepted ? caret : caretBefore);
    };
    el.addEventListener('input', (event) => { if (!event.isComposing) commit(); });
    el.addEventListener('compositionend', commit);
  }

  for (const [key, el] of Object.entries(fieldEls)) {
    el.maxLength = SLOTS[key].max;
    let caretBefore = 0;
    el.addEventListener('beforeinput', () => { caretBefore = el.selectionStart; });
    el.addEventListener('input', () => {
      const accepted = change({ text: { [key]: clean(key, el.value) } });
      if (!accepted) el.setSelectionRange(caretBefore, caretBefore);
    });
  }

  for (const el of sizeEls) {
    const key = el.dataset.size;
    [el.min, el.max] = LIMITS[key];
    el.addEventListener('input', () => {
      const value = el.valueAsNumber;
      // Beim Tippen sind Zwischenstände wie "2" oder "28" erlaubt, sie ändern noch nichts.
      if (Number.isFinite(value) && value === clamp(key, value)) change({ size: { [key]: value } });
    });
    el.addEventListener('change', () => {
      const value = el.valueAsNumber;
      if (Number.isFinite(value) && roundSize(key, value) !== roundSize(key, state.size[key])) {
        change({ size: { [key]: clamp(key, roundSize(key, value)) } });
      }
      el.value = roundSize(key, state.size[key]);
    });
  }

  $('#controls').addEventListener('submit', (event) => event.preventDefault());
  $('#resetSize').addEventListener('click', () => {
    const { width, height, batch: batchWidth } = DEFAULTS.size;
    change({ size: { width, height, batch: batchWidth } });
  });
  const resetDialog = $('#resetDialog');
  $('#resetAll').addEventListener('click', () => {
    resetDialog.returnValue = ''; // Escape lässt sonst die letzte Antwort stehen
    resetDialog.showModal();
  });
  resetDialog.addEventListener('close', () => {
    if (resetDialog.returnValue !== 'reset') return;
    $('#scale').value = '1';
    change(structuredClone(DEFAULTS));
    $('#exportStatus').classList.remove('warn');
    $('#exportStatus').textContent = 'Alles auf die Vorgaben zurückgesetzt';
  });

  /* ---------- Export ---------- */

  function fileName(ext) {
    const slug = `${state.text.name.replace(/-\n/g, '-')} ${state.text.weight}`
      .toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `etikett${slug ? `-${slug}` : ''}.${ext}`;
  }

  async function run(ext, build) {
    const buttons = [$('#savePng'), $('#savePdf')];
    const status = $('#exportStatus');
    buttons.forEach((b) => { b.disabled = true; });
    status.classList.remove('warn');
    status.textContent = `${ext.toUpperCase()} wird erstellt …`;
    try {
      const { blob } = await build();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName(ext);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      status.textContent = `${link.download} erstellt`;
    } catch (error) {
      console.error(error);
      status.classList.add('warn');
      status.textContent = `${ext.toUpperCase()} konnte nicht erstellt werden. Seite neu laden und nochmals versuchen.`;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  }
  const scale = () => Number($('#scale').value);
  $('#savePng').addEventListener('click', () => run('png', () => LabelExport.toPng(label, scale())));
  $('#savePdf').addEventListener('click', () => run('pdf', () => LabelExport.toPdf(label, scale(), state.size.printHeight * 10)));

  /* ---------- Start ---------- */

  async function start() {
    for (const img of label.querySelectorAll('img')) img.src = window.LABEL_IMAGES[img.dataset.image];
    const fonts = ["72px 'Special Elite'", '300 72px Oswald', '400 84px Oswald', '500 124px Oswald'];
    const loaded = await Promise.all(fonts.map((font) => document.fonts.load(font, 'Aäöüß09').catch(() => [])));
    change({});
    new ResizeObserver(zoomToFit).observe(viewport);

    const status = $('#exportStatus');
    if (loaded.some((faces) => faces.length === 0)) {
      status.classList.add('warn');
      status.textContent = 'Schriften nicht geladen. Internetverbindung prüfen und Seite neu laden.';
      return;
    }
    $('#savePng').disabled = false;
    $('#savePdf').disabled = !window.jspdf;
  }
  start().finally(() => document.dispatchEvent(new Event('editor:ready')));
})();
