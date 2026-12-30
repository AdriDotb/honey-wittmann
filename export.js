/*
  Zeichnet das Etikett auf ein Canvas. Positionen, Schriftgrößen und Zeilenumbrüche
  werden aus dem fertigen Browser-Layout gemessen, nicht neu berechnet.
  Dadurch entspricht der Export der Vorschau.
*/
window.LabelExport = (() => {
  const fontOf = (style) => `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

  /** Zeilen eines Textelements mit linker Kante und Grundlinie. */
  function measureLines(el) {
    const node = el.firstChild;
    if (!node) return [];
    const text = node.data;

    // Ein leerer Inline-Block sitzt mit der Unterkante exakt auf der Grundlinie.
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0';
    const line = document.createElement('span');
    el.replaceChildren(line);
    line.append(probe, node);
    const firstBaseline = probe.getBoundingClientRect().bottom;

    const lines = [];
    const range = document.createRange();
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rects = range.getClientRects();
      const rect = rects[rects.length - 1];
      if (!rect) continue;
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.top - rect.top) < 2) last.text += text[i];
      else lines.push({ text: text[i], left: rect.left, top: rect.top });
    }
    // Leerzeilen am Anfang haben keine Zeichen, die Grundlinie der Messung liegt aber in der ersten.
    const blankLines = text.match(/^\n*/)[0].length;
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
    for (const l of lines) {
      l.baseline = firstBaseline + blankLines * lineHeight + (l.top - lines[0].top);
    }
    return lines;
  }

  function drawCover(ctx, img, x, y, w, h) {
    const ratio = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const sw = w / ratio;
    const sh = h / ratio;
    ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
  }

  async function toCanvas(label, scale) {
    // Unverkleinerte Kopie außerhalb des Bildschirms, damit exakt gemessen wird.
    const copy = label.cloneNode(true);
    copy.removeAttribute('id');
    copy.inert = true;
    copy.style.transform = 'none';
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden';
    holder.append(copy);
    document.body.append(holder);

    try {
      const texts = [...copy.querySelectorAll('[data-text], .slot')].filter((el) => el.textContent);
      await Promise.all(texts.map((el) => document.fonts.load(fontOf(getComputedStyle(el)), el.textContent)));
      await Promise.all([...copy.querySelectorAll('img')].map((img) => img.decode()));

      const origin = copy.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(origin.width * scale);
      canvas.height = Math.round(origin.height * scale);
      // willReadFrequently rechnet per Software: gleiches Etikett, gleiches Bild, in PNG und PDF.
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      ctx.scale(scale, scale);
      ctx.imageSmoothingQuality = 'high';

      ctx.fillStyle = getComputedStyle(copy).backgroundColor;
      ctx.fillRect(0, 0, origin.width, origin.height);
      const batch = copy.querySelector('.batch');
      ctx.fillStyle = getComputedStyle(batch).backgroundColor;
      ctx.fillRect(0, 0, batch.getBoundingClientRect().width, origin.height);

      for (const img of copy.querySelectorAll('img')) {
        const r = img.getBoundingClientRect();
        drawCover(ctx, img, r.left - origin.left, r.top - origin.top, r.width, r.height);
      }

      ctx.textBaseline = 'alphabetic';
      for (const el of texts) {
        const style = getComputedStyle(el);
        ctx.font = fontOf(style);
        ctx.fillStyle = style.color;
        ctx.fontKerning = 'normal';
        ctx.textRendering = 'geometricPrecision';
        for (const l of measureLines(el)) {
          ctx.fillText(l.text, l.left - origin.left, l.baseline - origin.top);
        }
      }
      return canvas;
    } finally {
      holder.remove();
    }
  }

  async function toPng(label, scale) {
    const canvas = await toCanvas(label, scale);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG konnte nicht erzeugt werden');
    return { blob, width: canvas.width, height: canvas.height };
  }

  /** Weiße A4-Seite im Hochformat, das PNG verlustfrei ganz oben, waagrecht mittig. */
  async function toPdf(label, scale, heightMm) {
    const png = await toPng(label, scale);
    const bytes = new Uint8Array(await png.blob.arrayBuffer());
    const pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const widthMm = heightMm * png.width / png.height;
    const pageW = pdf.internal.pageSize.getWidth();
    pdf.addImage(bytes, 'PNG', (pageW - widthMm) / 2, 0, widthMm, heightMm, undefined, 'FAST');
    return { blob: pdf.output('blob') };
  }

  return { toPng, toPdf };
})();
