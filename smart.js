// ความสามารถ "อัจฉริยะ" ที่ทำในเครื่อง ไม่มีค่าใช้จ่าย

// ---------- ปรับเส้นที่วาดด้วยมือให้เป็นรูปทรง ----------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function lineDist(p, a, b) {
  const len = dist(a, b);
  if (!len) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len ** 2));
  return dist(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}
function simplify(points, tolerance) {
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = lineDist(points[i], points[0], points.at(-1));
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

// คืนค่าจุดของรูปทรงที่ใกล้เคียง หรือคืนเส้นเดิมถ้าไม่แน่ใจ
export function recognise(points) {
  if (points.length < 4) return points;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = x1 - x0, h = y1 - y0, size = Math.hypot(w, h);
  if (size < 30) return points;
  const first = points[0], last = points.at(-1);
  if (dist(first, last) > size * .75 && points.every(p => lineDist(p, first, last) < size * .06)) return [first, last];
  const length = points.slice(1).reduce((s, p, i) => s + dist(points[i], p), 0);
  if (dist(first, last) > length * .15 || Math.min(w, h) < 20) return points;

  // เติมจุดให้ระยะห่างเท่ากัน จะได้ไม่ลำเอียงตามความเร็วมือ
  const even = [];
  for (let i = 1; i < points.length; i++) {
    const n = Math.max(1, Math.ceil(dist(points[i - 1], points[i]) / 4));
    for (let j = 0; j < n; j++) even.push([0, 1].map(k => points[i - 1][k] + (points[i][k] - points[i - 1][k]) * j / n));
  }
  const mean = f => even.reduce((s, p) => s + f(p), 0) / even.length;
  const cx = x0 + w / 2, cy = y0 + h / 2;
  const ellipse = mean(p => Math.abs(Math.hypot((p[0] - cx) / (w / 2), (p[1] - cy) / (h / 2)) - 1));
  const rect = mean(p => Math.min(p[0] - x0, x1 - p[0], p[1] - y0, y1 - p[1])) / Math.min(w, h);
  if (rect < .045) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(p => p.map(Math.round));

  // สามเหลี่ยม: แบ่งที่จุดไกลสุดก่อน เพราะจุดเริ่มกับจุดจบอยู่ที่เดียวกัน
  let far = 0;
  points.forEach((p, i) => { if (dist(p, first) > dist(points[far], first)) far = i; });
  let corners = [...simplify(points.slice(0, far + 1), size * .08).slice(0, -1), ...simplify(points.slice(far), size * .08)].slice(0, -1);
  corners = corners.filter((p, i) => lineDist(p, corners.at(i - 1), corners[(i + 1) % corners.length]) > size * .08);
  if (corners.length === 3 && ellipse > .09) return [...corners, corners[0]].map(p => p.map(Math.round));
  if (ellipse < .12) return Array.from({ length: 49 }, (_, i) => [
    Math.round(cx + w / 2 * Math.cos(i * Math.PI / 24)), Math.round(cy + h / 2 * Math.sin(i * Math.PI / 24))]);
  return points;
}

// ---------- จัดกลุ่มโน้ตที่ใช้คำคล้ายกัน ----------
const STOP = new Set(('ที่ และ หรือ ของ ใน ให้ ได้ เป็น มี ไม่ การ ความ จะ ก็ แต่ กับ จาก ไป มา อยู่ แล้ว ด้วย นี้ นั้น ว่า คือ อยาก ควร ต้อง ' +
  'ทำ ใช้ เพิ่ม ลด มาก น้อย ขึ้น ลง คน เรา มัน อะไร อย่าง เพื่อ โดย ตาม ซึ่ง ยัง อีก ทุก บาง กว่า ดี ๆ the a an of to in for and or is are be with on').split(' '));

export function words(text) {
  const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
  return [...new Set([...segmenter.segment(text.toLowerCase())]
    .filter(s => s.isWordLike && s.segment.length > 1 && !STOP.has(s.segment))
    .map(s => s.segment))];
}

// items: [{id, text}] คืนค่า [{title, ids}]
export function cluster(items) {
  const bags = items.map(i => ({ id: i.id, words: words(i.text) }));
  const freq = {};
  for (const b of bags) for (const w of b.words) freq[w] = (freq[w] || 0) + 1;
  // เลือกคำที่ครอบคลุมโน้ตที่เหลือมากที่สุดทีละคำ
  let left = bags;
  const groups = [];
  for (;;) {
    let best = null;
    for (const w of Object.keys(freq)) {
      const hit = left.filter(b => b.words.includes(w));
      if (hit.length >= 2 && (!best || hit.length > best.hit.length || (hit.length === best.hit.length && w.length > best.word.length))) best = { word: w, hit };
    }
    if (!best) break;
    groups.push({ title: best.word, ids: best.hit.map(b => b.id) });
    left = left.filter(b => !best.hit.includes(b));
  }
  if (left.length) groups.push({ title: 'อื่น ๆ', ids: left.map(b => b.id) });
  return groups;
}

// ---------- ย่อรูป และแปลง PDF เป็นภาพ ----------
const MAX_CHARS = 400000;

function shrink(source, width, height) {
  const canvas = document.createElement('canvas');
  for (let edge = 1400, quality = .85; ; edge *= .8, quality = Math.max(.5, quality - .08)) {
    const k = Math.min(1, edge / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * k));
    canvas.height = Math.max(1, Math.round(height * k));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(source, 0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL('image/jpeg', quality);
    if (src.length <= MAX_CHARS) return { src, w: canvas.width, h: canvas.height };
  }
}

const PDF = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/';
export const MAX_PAGES = 5;

export async function filePages(file) {
  if (file.type.startsWith('image/')) {
    const bitmap = await createImageBitmap(file);
    return { total: 1, pages: [shrink(bitmap, bitmap.width, bitmap.height)] };
  }
  if (file.type !== 'application/pdf') throw new Error('รองรับเฉพาะรูปภาพและ PDF (ไฟล์ Word หรือ PowerPoint ให้บันทึกเป็น PDF ก่อน)');
  const pdfjs = await import(PDF + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDF + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    pages.push(shrink(canvas, canvas.width, canvas.height));
  }
  return { total: doc.numPages, pages };
}
