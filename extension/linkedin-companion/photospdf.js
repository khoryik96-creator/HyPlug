/*
 * A CV sent as several photos, as one PDF (1.12.0): a page per photo, in
 * the order given, each photo's JPEG put in as it is (PDF draws JPEGs
 * itself), the page A4-wide in the photo's own proportions. HyPlug reads
 * the PDF like a scanned CV. No library: the PDF is written here.
 */
(() => {
  const PAGE_WIDTH = 595; // A4's width in points

  /** pages: [{jpeg: Uint8Array, width, height}] (pixels) → the PDF's bytes. */
  function photosPdf(pages) {
    if (!pages.length) throw new Error('No pictures.');
    const enc = new TextEncoder();
    const parts = [];
    const offsets = [];
    let length = 0;
    const put = chunk => { const b = typeof chunk === 'string' ? enc.encode(chunk) : chunk; parts.push(b); length += b.length; };
    const object = (n, body) => { offsets[n] = length; put(`${n} 0 obj\n`); for (const b of body) put(b); put('\nendobj\n'); };

    put('%PDF-1.4\n');
    const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    object(2, [`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`]);
    pages.forEach((p, i) => {
      const page = 3 + i * 3, content = page + 1, image = page + 2;
      const w = PAGE_WIDTH, h = Math.max(1, Math.round((PAGE_WIDTH * p.height) / p.width));
      const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
      object(page, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`]);
      object(content, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
      object(image, [`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    });
    const count = 3 + pages.length * 3;
    const xref = length;
    put(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const b of parts) { out.set(b, at); at += b.length; }
    return out;
  }

  /** A picture (any the browser opens) as a JPEG with its size: drawn on a canvas, white behind. */
  async function asJpeg(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    const jpeg = new Uint8Array(await (await canvas.convertToBlob({type: 'image/jpeg', quality: 0.92})).arrayBuffer());
    return {jpeg, width: bitmap.width, height: bitmap.height};
  }

  globalThis.hyplugPhotosPdf = {photosPdf, asJpeg};
})();
