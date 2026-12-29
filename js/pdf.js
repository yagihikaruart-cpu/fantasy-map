// Minimal PDF that embeds one JPEG page. Page size is in millimetres, including bleed.
export function jpegPdf(jpegBytes, widthMm, heightMm) {
  const wPt = widthMm * 72 / 25.4, hPt = heightMm * 72 / 25.4;
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [0];
  let pos = 0;
  const push = (u8) => { parts.push(u8); pos += u8.length; };
  const pushStr = (s) => push(enc.encode(s));
  pushStr('%PDF-1.4\n');
  const objs = [];
  const add = (body) => { objs.push(body); };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(2)} ${hPt.toFixed(2)}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`);
  const content = `q ${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} 0 0 cm /Im0 Do Q`;
  add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const imgHead = `<< /Type /XObject /Subtype /Image /Width ${jpegBytes.w} /Height ${jpegBytes.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.bytes.length} >>\nstream\n`;
  for (let i = 0; i < objs.length; i++) {
    offsets.push(pos);
    pushStr(`${i + 1} 0 obj\n${objs[i]}\nendobj\n`);
  }
  offsets.push(pos);
  pushStr(`5 0 obj\n${imgHead}`);
  push(jpegBytes.bytes);
  pushStr('\nendstream\nendobj\n');
  const xref = pos;
  pushStr(`xref\n0 6\n0000000000 65535 f \n`);
  for (let i = 1; i <= 5; i++) pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(pos);
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return new Blob([out], { type: 'application/pdf' });
}

export async function canvasJpeg(canvas, quality = 0.92) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
  const buf = new Uint8Array(await blob.arrayBuffer());
  return { bytes: buf, w: canvas.width, h: canvas.height };
}
