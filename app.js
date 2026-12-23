import { recognise, cluster, filePages, MAX_PAGES } from './smart.js';

const $ = id => document.getElementById(id);
const COLORS = ['#fff0a3', '#ffc9d6', '#bfe6ff', '#c9f2c0', '#e3d0ff', '#ffd3a8'];
const NS = 'http://www.w3.org/2000/svg';
const W = 190, H = 130;

let store, code, root, me = '', group = 1, color = COLORS[0], tool = 'move';
let room = {}, view = { x: 40, y: 40, k: 1 };
let editing = null, linkFrom = null, dragging = null, picking = null, lastSpot = null;
const REACTIONS = { like: '👍', love: '❤️', idea: '💡', ask: '❓' };
// แต่ละช่อง: [ชื่อ, x, y, กว้าง, สูง]
const grid = (cols, names, w, h) => names.map((n, i) => [n, (i % cols) * (w + 20), Math.floor(i / cols) * (h + 20), w, h]);
const TEMPLATES = {
  '': ['กระดานเปล่า', []],
  swot: ['SWOT', grid(2, ['จุดแข็ง (S)', 'จุดอ่อน (W)', 'โอกาส (O)', 'อุปสรรค (T)'], 640, 480)],
  ssc: ['เริ่ม / หยุด / ทำต่อ', grid(3, ['ควรเริ่มทำ', 'ควรหยุดทำ', 'ควรทำต่อ'], 440, 700)],
  hmw: ['ปัญหาสู่ทางแก้', grid(3, ['ปัญหาที่พบ', 'เราจะ...ได้อย่างไร', 'ไอเดียทางแก้'], 440, 700)],
  matrix: ['คุณค่า / ความยาก', grid(2, ['คุณค่าสูง ทำง่าย', 'คุณค่าสูง ทำยาก', 'คุณค่าต่ำ ทำง่าย', 'คุณค่าต่ำ ทำยาก'], 640, 480)],
  crazy8: ['Crazy 8s', grid(4, [1, 2, 3, 4, 5, 6, 7, 8].map(n => `ไอเดียที่ ${n}`), 320, 340)],
};
const noteEls = new Map(), picEls = new Map();
const INKS = ['#334155', '#d32f2f', '#1565c0', '#2e7d32', '#f9a825'];
let ink = INKS[0], shapes = true;
const history_ = [];
// ย้อนกลับได้เฉพาะสิ่งที่ตัวเองเพิ่งทำ ในกลุ่มที่ทำ
const record = changes => { history_.push(changes); if (history_.length > 50) history_.shift(); };

const isHost = () => room.meta?.owner === store.uid;
const frozen = () => !!room.meta?.locked && !isHost();
const secret = n => !!room.meta?.hidden && n.uid !== store.uid;
const author = n => (room.meta?.anon && n.uid !== store.uid ? 'ไม่ระบุชื่อ' : n.name);
const frames = () => (TEMPLATES[room.meta?.template] || TEMPLATES[''])[1];
const data = kind => room[kind]?.['g' + group] || {};
const path = (kind, id) => `${root}/${kind}/g${group}${id ? '/' + id : ''}`;
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3000);
}
const save = promise => promise.catch(() => toast('บันทึกไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'));

// ---------- เข้าห้อง ----------
const params = new URLSearchParams(location.search);
$('code').value = (params.get('room') || '').toUpperCase();
try { $('name').value = localStorage.getItem('name') || ''; } catch {}

$('join').onsubmit = async e => {
  e.preventDefault();
  $('go').disabled = true;
  $('err').textContent = '';
  try {
    me = $('name').value.trim();
    if (!me) throw new Error('กรุณาใส่ชื่อ');
    store ??= await window.createStore();
    code = $('code').value.trim().toUpperCase();
    if (code) {
      if (!/^[A-Z0-9]{6}$/.test(code) || !(await store.get(`rooms/${code}/meta`))) throw new Error('ไม่พบห้องนี้ ตรวจรหัสอีกครั้ง');
    } else {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      code = Array.from(crypto.getRandomValues(new Uint8Array(6)), n => chars[n % 32]).join('');
      await store.set(`rooms/${code}/meta`, { owner: store.uid, groups: 1, voting: false, maxVotes: 3, endsAt: 0 });
    }
    try { localStorage.setItem('name', me); } catch {}
    root = `rooms/${code}`;
    history.replaceState(null, '', `?room=${code}`);
    $('landing').hidden = true;
    $('app').hidden = false;
    $('demo').hidden = !store.demo;
    $('roomCode').textContent = code;
    applyView();
    store.watch(root, v => { room = v || {}; render(); }, () => toast('การเชื่อมต่อถูกปฏิเสธ ตรวจกฎฐานข้อมูล'));
  } catch (err) {
    $('err').textContent = /[ก-๙]/.test(err.message) ? err.message : 'เชื่อมต่อไม่ได้: ' + err.message;
    $('go').disabled = false;
  }
};

// ---------- แสดงผล ----------
const votesOf = id => Object.values(data('votes')).filter(v => v[id]).length;
const myVotes = () => Object.keys(data('votes')[store.uid] || {}).filter(id => data('notes')[id]);

function render() {
  const meta = room.meta;
  if (!meta) return;
  if (group > meta.groups) group = 1;
  if (frozen()) {
    linkFrom = null;
    if (editing) document.activeElement?.blur();
    cancelGesture();
  }
  renderHeader(meta);
  renderFrames();
  followSpot(meta);
  renderImages();
  renderHeadings();
  renderNotes(meta);
  renderShapes();
}

function renderHeader(meta) {
  $('tabs').replaceChildren(...(meta.groups > 1 ? Array.from({ length: meta.groups }, (_, i) => {
    const b = el('button', i + 1 === group ? 'on' : '', `กลุ่ม ${i + 1}`);
    b.onclick = () => { group = i + 1; editing = linkFrom = null; render(); };
    return b;
  }) : []));
  $('host').hidden = !isHost();
  $('voteBtn').textContent = meta.voting ? 'ปิดโหวต' : 'เปิดโหวต';
  $('voteBtn').classList.toggle('on', meta.voting);
  $('votesLeft').textContent = meta.voting ? `เหลือ ${Math.max(0, meta.maxVotes - myVotes().length)} โหวต` : '';
  $('maxVotes').value = meta.maxVotes;
  $('groupCount').value = meta.groups;
  for (const [id, key, label] of [['hideBtn', 'hidden', ['ซ่อนความคิด', 'เปิดเผยความคิด']], ['anonBtn', 'anon', ['ซ่อนชื่อ', 'แสดงชื่อ']], ['lockBtn', 'locked', ['ล็อกกระดาน', 'ปลดล็อก']]]) {
    $(id).textContent = label[meta[key] ? 1 : 0];
    $(id).classList.toggle('on', !!meta[key]);
  }
  $('template').value = meta.template || '';
  $('status').textContent = [meta.locked && '🔒 กระดานล็อก', meta.hidden && '🙈 ยังไม่เปิดเผยความคิด'].filter(Boolean).join(' · ');
  $('add').disabled = frozen();
  tick();
}

function renderFrames() {
  $('frames').replaceChildren(...frames().map(([name, x, y, w, h]) => {
    const f = el('div', 'frame', name);
    Object.assign(f.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    return f;
  }));
}

function followSpot(meta) {
  const s = meta.spot;
  const first = lastSpot === null;
  if (!s || s.t === lastSpot) { lastSpot ??= 0; return; }
  lastSpot = s.t;
  // คนที่เพิ่งเข้าห้องจะไม่ถูกดึงตามคำสั่งเก่า
  if (isHost() || (first && store.now() - s.t > 15000)) return;
  if (s.g !== group) { group = s.g; editing = linkFrom = null; renderHeader(meta); }
  const vw = $('viewport').clientWidth, vh = $('viewport').clientHeight;
  const k = Math.max(.15, Math.min(3, s.w / Math.max(1, vw) > 1 ? s.k * vw / s.w : s.k));
  view = { k, x: vw / 2 - s.x * k, y: vh / 2 - s.y * k };
  applyView();
  toast('ผู้สอนพามาดูตรงนี้');
}

function renderImages() {
  const images = data('images');
  for (const [id, node] of picEls) if (!images[id]) { node.remove(); picEls.delete(id); }
  for (const [id, p] of Object.entries(images)) {
    let node = picEls.get(id);
    if (!node) {
      node = el('div', 'pic');
      node.dataset.id = id;
      const img = el('img');
      img.alt = 'รูปบนกระดาน';
      const del = el('button', '', 'ลบ');
      del.onclick = () => removeImage(node.dataset.id);
      node.append(img, del, el('div', 'grip'));
      picEls.set(id, node);
      $('images').append(node);
    }
    const [img, del, grip] = node.children;
    if (img.getAttribute('src') !== p.src && /^data:image\/jpeg;base64,/.test(p.src)) img.src = p.src;
    if (dragging !== id) Object.assign(node.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px' });
    const mine = (p.uid === store.uid || isHost()) && !frozen();
    del.hidden = !mine;
    grip.hidden = frozen();
  }
}
function removeImage(id) {
  const old = data('images')[id];
  if (!old || frozen()) return;
  record({ [path('images', id)]: old });
  save(store.set(path('images', id), null));
}
function renderHeadings() {
  $('headings').replaceChildren(...Object.values(data('headings')).map(h => {
    const node = el('div', 'heading', h.text);
    Object.assign(node.style, { left: h.x + 'px', top: h.y + 'px' });
    return node;
  }));
}

function renderNotes(meta) {
  const notes = data('notes');
  for (const [id, node] of noteEls) if (!notes[id]) { node.remove(); noteEls.delete(id); if (editing === id) editing = null; }
  for (const [id, n] of Object.entries(notes)) {
    let node = noteEls.get(id);
    if (!node) {
      node = el('div', 'note');
      node.dataset.id = id;
      node.append(el('div', 'text'), el('div', 'foot'));
      noteEls.set(id, node);
      $('notes').append(node);
    }
    if (dragging !== id) { node.style.left = n.x + 'px'; node.style.top = n.y + 'px'; }
    node.style.background = n.color;
    node.classList.toggle('from', linkFrom === id);
    node.classList.toggle('secret', secret(n));
    if (editing !== id) node.firstChild.textContent = secret(n) ? 'ความคิดที่ยังซ่อนอยู่' : n.text || 'แตะสองครั้งเพื่อพิมพ์';
    const foot = [el('span', 'who', author(n))];
    const mine = (n.uid === store.uid || isHost()) && !frozen();
    const count = votesOf(id);
    if (meta.voting && !secret(n)) {
      const voted = !!data('votes')[store.uid]?.[id];
      const b = el('button', voted ? 'on' : '', `▲ ${count}`);
      b.onclick = () => {
        if (!voted && myVotes().length >= room.meta.maxVotes) return toast('ใช้โหวตครบแล้ว กดโหวตเดิมเพื่อเอาคืน');
        save(store.set(path('votes', `${store.uid}/${id}`), voted ? null : true));
      };
      foot.push(b);
    } else if (count) foot.push(el('b', '', `▲ ${count}`));
    if (mine) {
      const edit = el('button', '', 'แก้');
      edit.onclick = () => startEdit(id);
      if (secret(n)) edit.hidden = true;
      const del = el('button', '', 'ลบ');
      del.onclick = () => { if (confirm('ลบโน้ตนี้?')) removeNote(id); };
      foot.push(edit, del);
    }
    node.querySelector('.foot').replaceChildren(...foot);
    renderReactions(node, id, n);
  }
}

function renderReactions(node, id, n) {
  let row = node.querySelector('.reacts');
  if (!row) node.append(row = el('div', 'reacts'));
  if (secret(n)) return row.replaceChildren();
  const all = Object.values(data('reactions'));
  const buttons = Object.entries(REACTIONS).flatMap(([key, icon]) => {
    const count = all.filter(u => u[id]?.[key]).length;
    if (!count && picking !== id) return [];
    const mine = !!data('reactions')[store.uid]?.[id]?.[key];
    const b = el('button', mine ? 'on' : '', `${icon} ${count || ''}`);
    b.onclick = () => { picking = null; save(store.set(path('reactions', `${store.uid}/${id}/${key}`), mine ? null : true)); render(); };
    return [b];
  });
  const more = el('button', '', picking === id ? '×' : '☺+');
  more.setAttribute('aria-label', 'แสดงความรู้สึก');
  more.onclick = () => { picking = picking === id ? null : id; render(); };
  row.replaceChildren(...buttons, more);
}

function removeNote(id) {
  const changes = { [`notes/g${group}/${id}`]: null };
  for (const [lid, l] of Object.entries(data('links'))) if (l.from === id || l.to === id) changes[`links/g${group}/${lid}`] = null;
  for (const [sid, s] of Object.entries(data('strokes'))) if (s.n === id) changes[`strokes/g${group}/${sid}`] = null;
  const undo = {};
  for (const key of Object.keys(changes)) {
    const [kind, , item_] = key.split('/');
    undo[`${root}/${key}`] = data(kind)[item_];
  }
  record(undo);
  save(store.update(root, changes));
}

function startEdit(id) {
  const n = data('notes')[id], node = noteEls.get(id);
  if (!n || editing || frozen() || secret(n) || (n.uid !== store.uid && !isHost())) return;
  editing = id;
  const box = el('textarea');
  box.maxLength = 280;
  box.value = n.text;
  node.firstChild.replaceChildren(box);
  box.focus();
  const commit = () => {
    if (editing !== id) return;
    editing = null;
    const text = box.value.slice(0, 280);
    if (data('notes')[id]) save(store.set(path('notes', `${id}/text`), text));
    node.firstChild.textContent = text || 'แตะสองครั้งเพื่อพิมพ์';
  };
  box.onblur = commit;
  box.onkeydown = e => {
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey && !e.isComposing)) { e.preventDefault(); box.blur(); }
  };
}

const svg = (d, attrs) => {
  const p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ d, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...attrs })) p.setAttribute(k, v);
  return p;
};
function item(kind, id, d, attrs) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'item');
  g.dataset.kind = kind;
  g.dataset.id = id;
  g.append(svg(d, attrs), svg(d, { class: 'hit' }));
  return g;
}
const centre = n => [n.x + W / 2, n.y + H / 2];
// จุดบนขอบโน้ต เพื่อให้หัวลูกศรไม่ถูกโน้ตบัง
function edge([x1, y1], [x2, y2]) {
  const t = Math.min(1, (W / 2 + 6) / Math.abs(x2 - x1 || 1e-6), (H / 2 + 6) / Math.abs(y2 - y1 || 1e-6));
  return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
}
function renderShapes() {
  const notes = data('notes');
  $('strokes').replaceChildren(...Object.entries(data('strokes'))
    .filter(([, s]) => !s.n || (notes[s.n] && !secret(notes[s.n])))
    .map(([id, s]) => {
      const g = item('strokes', id, s.d, { stroke: s.c || '#334155', 'stroke-width': s.w || 3, 'stroke-opacity': s.h ? .35 : 1 });
      if (s.n) {
        g.dataset.note = s.n;
        const [x, y] = dragging === s.n && gesture?.pos ? gesture.pos : [notes[s.n].x, notes[s.n].y];
        g.setAttribute('transform', `translate(${x} ${y})`);
      }
      return g;
    }));
  $('links').replaceChildren(...Object.entries(data('links')).filter(([, l]) => notes[l.from] && notes[l.to]).map(([id, l]) => {
    const a = centre(notes[l.from]), b = centre(notes[l.to]);
    return item('links', id, `M${edge(a, b)}L${edge(b, a)}`, { stroke: '#334155', 'stroke-width': 3, 'marker-end': 'url(#head)' });
  }));
}

// ---------- มุมมองกระดาน ----------
function applyView() {
  $('world').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
  $('viewport').style.backgroundPosition = `${view.x}px ${view.y}px`;
  $('viewport').style.backgroundSize = `${28 * view.k}px ${28 * view.k}px`;
}
const local = e => { const r = $('viewport').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const toWorld = ([x, y]) => [Math.round((x - view.x) / view.k), Math.round((y - view.y) / view.k)];
function zoom(factor, [x, y] = [$('viewport').clientWidth / 2, $('viewport').clientHeight / 2]) {
  const k = Math.min(3, Math.max(.15, view.k * factor));
  view = { k, x: x - (x - view.x) * k / view.k, y: y - (y - view.y) * k / view.k };
  applyView();
}
function fit() {
  const points = Object.values(data('notes')).flatMap(n => [[n.x, n.y], [n.x + W, n.y + H]]);
  for (const [, x, y, w, h] of frames()) points.push([x, y], [x + w, y + h]);
  for (const p of Object.values(data('images'))) points.push([p.x, p.y], [p.x + p.w, p.y + p.h]);
  for (const h of Object.values(data('headings'))) points.push([h.x, h.y]);
  for (const s of Object.values(data('strokes'))) {
    const nums = s.d.match(/-?\d+/g).map(Number);
    const at = s.n ? data('notes')[s.n] : { x: 0, y: 0 };
    if (!at) continue;
    for (let i = 0; i + 1 < nums.length; i += 2) points.push([nums[i] + at.x, nums[i + 1] + at.y]);
  }
  if (!points.length) { view = { x: 40, y: 40, k: 1 }; return applyView(); }
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), vw = $('viewport').clientWidth, vh = $('viewport').clientHeight;
  const k = Math.min(1.2, (vw - 60) / (Math.max(...xs) - x0 || 1), (vh - 100) / (Math.max(...ys) - y0 || 1));
  view = { k, x: (vw - (Math.max(...xs) - x0) * k) / 2 - x0 * k, y: 30 - y0 * k };
  applyView();
}

// ---------- เมาส์และนิ้ว ----------
const pointers = new Map();
let gesture = null, lastTap = { id: null, t: 0 };

$('viewport').onpointerdown = e => {
  if (e.target.closest('button,textarea')) return;
  if (document.activeElement?.tagName === 'TEXTAREA') document.activeElement.blur();
  e.preventDefault();
  $('viewport').setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, local(e));
  if (pointers.size === 2) {
    cancelGesture();
    gesture = { type: 'pinch', ...pinch() };
    return;
  }
  const p = local(e), w = toWorld(p);
  if (frozen()) { gesture = { type: 'pan', start: p, x: view.x, y: view.y }; return; }
  const id = e.target.closest('.note')?.dataset.id;
  const pic = e.target.closest('.pic');
  if (tool === 'erase') { gesture = { type: 'erase' }; erase(e); }
  else if (tool === 'pen' || tool === 'marker' || tool === 'line') gesture = { type: tool, points: [w], note: id };
  else if (tool === 'arrow' && id) {
    if (!linkFrom) { linkFrom = id; toast('แตะโน้ตปลายทางของลูกศร'); }
    else {
      if (linkFrom !== id) {
        const target = path('links', store.newId());
        record({ [target]: null });
        save(store.set(target, { from: linkFrom, to: id }));
      }
      linkFrom = null;
    }
    render();
  } else if (id && tool === 'move') {
    const n = data('notes')[id];
    gesture = { type: 'note', id, start: p, x: n.x, y: n.y, moved: false, sent: 0 };
  } else if (pic && tool === 'move') {
    const id = pic.dataset.id, old = data('images')[id];
    gesture = { type: e.target.classList.contains('grip') ? 'resize' : 'pic', id, start: p, old, moved: false };
  } else gesture = { type: 'pan', start: p, x: view.x, y: view.y };
};

$('viewport').onpointermove = e => {
  if (!pointers.has(e.pointerId)) return;
  const p = local(e);
  pointers.set(e.pointerId, p);
  const g = gesture;
  if (!g) return;
  if (g.type === 'pinch') {
    if (pointers.size < 2) return;
    const now = pinch();
    view.x += now.mid[0] - g.mid[0];
    view.y += now.mid[1] - g.mid[1];
    zoom(now.dist / g.dist, now.mid);
    Object.assign(g, now);
  } else if (g.type === 'pan') {
    view.x = g.x + p[0] - g.start[0];
    view.y = g.y + p[1] - g.start[1];
    applyView();
  } else if (g.type === 'note') {
    const dx = p[0] - g.start[0], dy = p[1] - g.start[1];
    if (!g.moved && Math.hypot(dx, dy) < 5) return;
    g.moved = true;
    dragging = g.id;
    g.pos = [Math.round(g.x + dx / view.k), Math.round(g.y + dy / view.k)];
    const node = noteEls.get(g.id);
    if (node) [node.style.left, node.style.top] = g.pos.map(v => v + 'px');
    for (const stroke of $('strokes').children) if (stroke.dataset.note === g.id) stroke.setAttribute('transform', `translate(${g.pos})`);
    if (Date.now() - g.sent > 100) { g.sent = Date.now(); moveNote(g); }
  } else if (g.type === 'erase') erase(e);
  else if (g.type === 'pic' || g.type === 'resize') {
    const dx = (p[0] - g.start[0]) / view.k, dy = (p[1] - g.start[1]) / view.k;
    g.moved = true;
    dragging = g.id;
    const o = g.old, k = Math.max(80 / o.w, (o.w + dx) / o.w);
    g.value = g.type === 'pic' ? { x: Math.round(o.x + dx), y: Math.round(o.y + dy) }
      : { w: Math.round(o.w * k), h: Math.round(o.h * k) };
    const node = picEls.get(g.id);
    if (node) for (const [key, v] of Object.entries(g.value)) node.style[{ x: 'left', y: 'top', w: 'width', h: 'height' }[key]] = v + 'px';
  } else {
    const w = toWorld(p), last = g.points.at(-1);
    if (g.type === 'line') g.points[1] = w;
    else if (Math.hypot(w[0] - last[0], w[1] - last[1]) > 3 / view.k && g.points.length < 800) g.points.push(w);
    for (const [k, v] of Object.entries({ d: 'M' + g.points.join('L'), stroke: ink, 'stroke-width': strokeWidth(g.type), 'stroke-opacity': g.type === 'marker' ? .35 : 1 })) $('draft').setAttribute(k, v);
  }
};

$('viewport').onpointerup = $('viewport').onpointercancel = e => {
  if (!pointers.delete(e.pointerId)) return;
  const g = gesture;
  gesture = null;
  if (!g) return;
  if (g.type === 'note') {
    if (g.moved) {
      dragging = null;
      record({ [path('notes', `${g.id}/x`)]: g.x, [path('notes', `${g.id}/y`)]: g.y });
      moveNote(g);
    }
    else {
      if (lastTap.id === g.id && Date.now() - lastTap.t < 400) startEdit(g.id);
      lastTap = { id: g.id, t: Date.now() };
    }
  } else if ((g.type === 'pic' || g.type === 'resize') && g.moved) {
    dragging = null;
    if (!data('images')[g.id]) return;
    record(Object.fromEntries(Object.keys(g.value).map(k => [path('images', `${g.id}/${k}`), g.old[k]])));
    save(store.update(path('images', g.id), g.value));
  } else if (g.points?.length > 1) {
    const points = g.type === 'pen' && shapes ? recognise(g.points) : g.points;
    const target = path('strokes', store.newId());
    const stroke = { c: ink, w: strokeWidth(g.type), h: g.type === 'marker' };
    const note = g.note && data('notes')[g.note];
    if (note) stroke.n = g.note;
    stroke.d = 'M' + points.map(([x, y]) => (note ? [x - note.x, y - note.y] : [x, y])).join('L');
    record({ [target]: null });
    save(store.set(target, stroke));
    $('draft').removeAttribute('d');
  }
};
const strokeWidth = type => +$('width').value * (type === 'marker' ? 5 : 1);
function erase(e) {
  // elementFromPoint ทำให้ลากยางลบผ่านได้หลายเส้น
  const shape = document.elementFromPoint(e.clientX, e.clientY)?.closest('.item');
  if (!shape) return;
  const { kind, id } = shape.dataset, old = data(kind)[id];
  if (!old) return;
  record({ [path(kind, id)]: old });
  save(store.set(path(kind, id), null));
}

function moveNote(g) {
  if (data('notes')[g.id]) save(store.update(path('notes', g.id), { x: g.pos[0], y: g.pos[1] }));
}
function cancelGesture() {
  if (['note', 'pic', 'resize'].includes(gesture?.type)) { dragging = null; render(); }
  $('draft').removeAttribute('d');
  gesture = null;
}
function pinch() {
  const [a, b] = [...pointers.values()];
  return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
}
$('viewport').addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0015), local(e)); }, { passive: false });
$('zin').onclick = () => zoom(1.25);
$('zout').onclick = () => zoom(.8);
$('fit').onclick = fit;

// ---------- ปุ่มเครื่องมือ ----------
function freeSpot() {
  const notes = Object.values(data('notes'));
  const [x, y] = toWorld([30, 30]);
  const cols = Math.max(1, Math.floor(($('viewport').clientWidth / view.k - 30) / (W + 16)));
  for (let i = 0; ; i++) {
    const p = { x: x + (i % cols) * (W + 16), y: y + Math.floor(i / cols) * (H + 30) };
    if (!notes.some(n => Math.abs(n.x - p.x) < W && Math.abs(n.y - p.y) < H)) return p;
  }
}
$('add').onclick = async () => {
  if (editing || frozen()) return;
  const id = store.newId();
  const written = store.set(path('notes', id), { ...freeSpot(), text: '', color, name: me, uid: store.uid });
  save(written);
  record({ [path('notes', id)]: null });
  // Firebase แสดงผลในเครื่องทันที จึงเริ่มพิมพ์ได้เลยโดยไม่ต้องรอเซิร์ฟเวอร์
  startEdit(id);
};
for (const c of COLORS) {
  const b = el('button', 'swatch' + (c === color ? ' on' : ''));
  b.style.background = c;
  b.setAttribute('aria-label', 'สีโน้ต');
  b.onclick = () => { color = c; [...$('colors').children].forEach(x => x.classList.toggle('on', x === b)); };
  $('colors').append(b);
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => {
  tool = b.dataset.tool;
  linkFrom = null;
  document.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x === b));
  const drawing = ['pen', 'marker', 'line'].includes(tool);
  $('viewport').className = drawing ? 'draw' : tool === 'erase' ? 'erase' : '';
  $('inkBar').hidden = !drawing;
  render();
};
$('sort').onclick = () => {
  if (frozen()) return toast('กระดานถูกล็อกอยู่');
  // การเรียงย้ายโน้ตของทุกคน จึงถามก่อน
  const ids = Object.keys(data('notes')).sort((a, b) => votesOf(b) - votesOf(a));
  if (!ids.length || !confirm('จัดเรียงโน้ตทั้งหมดตามคะแนน? ทุกคนจะเห็นตำแหน่งใหม่')) return;
  const changes = {};
  ids.forEach((id, i) => { changes[`${id}/x`] = (i % 5) * (W + 20); changes[`${id}/y`] = Math.floor(i / 5) * (H + 40); });
  record(Object.fromEntries(Object.keys(changes).map(k => {
    const [id, axis] = k.split('/');
    return [path('notes', k), data('notes')[id][axis]];
  })));
  save(store.update(path('notes'), changes));
  fit();
};

// ---------- ผู้สอน ----------
for (let i = 1; i <= 10; i++) $('maxVotes').add(new Option(i, i));
for (let i = 1; i <= 12; i++) $('groupCount').add(new Option(i, i));
const setMeta = changes => save(store.update(`${root}/meta`, changes));
$('maxVotes').onchange = e => setMeta({ maxVotes: +e.target.value });
$('groupCount').onchange = e => setMeta({ groups: +e.target.value });
$('voteBtn').onclick = () => setMeta({ voting: !room.meta.voting });
$('timerBtn').onclick = () => {
  const running = room.meta.endsAt > store.now();
  const mins = Math.min(180, Math.max(1, +$('mins').value || 5));
  setMeta({ endsAt: running ? 0 : Math.round(store.now() + mins * 60000) });
};
$('clearBtn').onclick = () => {
  if (!confirm(`ลบโน้ต เส้น และคะแนนทั้งหมดของกลุ่ม ${group}? กู้คืนไม่ได้`)) return;
  save(store.update(root, Object.fromEntries(['notes', 'links', 'strokes', 'votes', 'reactions', 'images', 'headings'].map(k => [`${k}/g${group}`, null]))));
};

$('hideBtn').onclick = () => setMeta({ hidden: !room.meta.hidden });
$('anonBtn').onclick = () => setMeta({ anon: !room.meta.anon });
$('lockBtn').onclick = () => setMeta({ locked: !room.meta.locked });
for (const [key, [name]] of Object.entries(TEMPLATES)) $('template').add(new Option(name, key));
$('template').onchange = e => {
  setMeta({ template: e.target.value });
  setTimeout(fit, 100);
};
$('spotBtn').onclick = () => {
  const vw = $('viewport').clientWidth, vh = $('viewport').clientHeight;
  const [x, y] = toWorld([vw / 2, vh / 2]);
  setMeta({ spot: { g: group, x, y, k: view.k, w: vw, t: store.now() } });
  toast('พาจอของทุกคนมาที่นี่แล้ว');
};

// ---------- ปากกา ย้อนกลับ เต็มจอ ----------
for (const c of INKS) {
  const b = el('button', 'swatch' + (c === ink ? ' on' : ''));
  b.style.background = c;
  b.setAttribute('aria-label', 'สีปากกา');
  b.onclick = () => { ink = c; [...$('inks').children].forEach(x => x.classList.toggle('on', x === b)); };
  $('inks').append(b);
}
$('shapeBtn').onclick = () => { shapes = !shapes; $('shapeBtn').classList.toggle('on', shapes); };
function undo() {
  if (frozen()) return toast('กระดานถูกล็อกอยู่');
  const changes = history_.pop();
  if (!changes) return toast('ไม่มีอะไรให้ย้อนกลับ');
  for (const [target, value] of Object.entries(changes)) {
    const parts = target.split('/');
    // ถ้ารายการถูกคนอื่นลบไปแล้ว ไม่ต้องคืนค่าตำแหน่ง
    if (parts.length === 6 && !room[parts[2]]?.[parts[3]]?.[parts[4]]) continue;
    save(store.set(target, value ?? null));
  }
}
$('undo').onclick = undo;
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest('input,textarea')) { e.preventDefault(); undo(); }
});
$('present').onclick = () => {
  const on = document.body.classList.toggle('present');
  $('present').textContent = on ? 'ออกจากเต็มจอ' : 'เต็มจอ';
  const change = on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement && document.exitFullscreen();
  change?.catch?.(() => {});
};

// ---------- รูปและ PDF ----------
async function addFile(file) {
  if (!file || !root) return;
  if (frozen()) return toast('กระดานถูกล็อกอยู่');
  const target = group;
  toast('กำลังเตรียมไฟล์...');
  try {
    const { pages, total } = await filePages(file);
    const [x, y] = toWorld([40, 40]);
    const undoSet = {};
    let left = x;
    for (const p of pages) {
      const k = Math.min(1, 420 / p.w);
      const key = `${root}/images/g${target}/${store.newId()}`;
      const value = { x: left, y, w: Math.round(p.w * k), h: Math.round(p.h * k), src: p.src, uid: store.uid };
      undoSet[key] = null;
      save(store.set(key, value));
      left += value.w + 20;
    }
    record(undoSet);
    toast(total > MAX_PAGES ? `ใส่ ${MAX_PAGES} หน้าแรกจาก ${total} หน้า` : 'ใส่ลงกระดานแล้ว');
  } catch (err) {
    toast(/[ก-๙]/.test(err.message) ? err.message : 'เปิดไฟล์นี้ไม่ได้');
  }
}
$('media').onclick = () => $('file').click();
$('file').onchange = e => { addFile(e.target.files[0]); e.target.value = ''; };
document.addEventListener('paste', e => addFile(e.clipboardData?.files[0]));
$('viewport').ondragover = e => e.preventDefault();
$('viewport').ondrop = e => { e.preventDefault(); addFile(e.dataTransfer.files[0]); };

// ---------- จัดกลุ่มและ AI (ผู้สอน) ----------
const ideas = () => Object.entries(data('notes')).filter(([, n]) => n.text.trim()).map(([id, n]) => ({ id, text: n.text }));
function arrange(groups, g) {
  const notes = room.notes?.['g' + g] || {};
  const changes = {}, undoSet = {};
  const headings = {};
  let x = 0;
  // วางใต้รูปที่มีอยู่ จะได้ไม่ทับกัน
  const top = Math.max(0, ...Object.values(room.images?.['g' + g] || {}).map(p => p.y + p.h + 90));
  groups.filter(c => c.ids.some(id => notes[id])).forEach(c => {
    const ids = c.ids.filter(id => notes[id]);
    const cols = Math.ceil(ids.length / 6);
    headings[store.newId()] = { x, y: top - 50, text: `${c.title} (${ids.length})`.slice(0, 80) };
    ids.forEach((id, i) => {
      for (const [axis, value] of [['x', x + Math.floor(i / 6) * (W + 12)], ['y', top + (i % 6) * (H + 40)]]) {
        changes[`notes/g${g}/${id}/${axis}`] = value;
        undoSet[`${root}/notes/g${g}/${id}/${axis}`] = notes[id][axis];
      }
    });
    x += cols * (W + 12) + 50;
  });
  undoSet[`${root}/headings/g${g}`] = room.headings?.['g' + g] ?? null;
  changes[`headings/g${g}`] = headings;
  record(undoSet);
  save(store.update(root, changes));
  setTimeout(fit, 200);
}
$('tidyBtn').onclick = () => {
  if (room.meta.hidden) return toast('เปิดเผยความคิดก่อนจัดกลุ่ม');
  const list = ideas();
  if (list.length < 2) return toast('ต้องมีโน้ตที่มีข้อความอย่างน้อย 2 แผ่น');
  if (confirm('ย้ายโน้ตของทุกคนเป็นกลุ่มตามคำที่ใช้คล้ายกัน? (กดย้อนกลับได้)')) arrange(cluster(list), group);
};

let aiQuestions = [];
$('aiBtn').onclick = () => {
  if (!window.AI_URL) return toast('ยังไม่ได้ตั้งค่า AI ดูวิธีใน README.md');
  if (room.meta.hidden) return toast('เปิดเผยความคิดก่อนใช้ AI');
  $('aiOut').textContent = '';
  $('aiPost').hidden = true;
  $('ai').showModal();
};
$('aiClose').onclick = () => $('ai').close();
for (const b of document.querySelectorAll('[data-ai]')) b.onclick = async () => {
  const list = ideas(), g = group, task = b.dataset.ai;
  if (!list.length) { $('aiOut').textContent = 'ยังไม่มีไอเดียในกลุ่มนี้'; return; }
  const buttons = document.querySelectorAll('[data-ai]');
  buttons.forEach(x => { x.disabled = true; });
  $('aiPost').hidden = true;
  $('aiOut').textContent = 'AI กำลังคิด...';
  try {
    const res = await fetch(window.AI_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: $('aiPass').value, task, ideas: list.map(i => i.text) }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    if (task === 'summary') $('aiOut').textContent = out.text;
    else if (task === 'questions') {
      aiQuestions = out.questions.map(String).slice(0, 6);
      $('aiOut').textContent = aiQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n\n');
      $('aiPost').hidden = false;
    } else {
      const used = new Set();
      const groups = out.groups.map(c => ({ title: String(c.title), ids: c.ids.map(n => list[n - 1]?.id).filter(id => id && !used.has(id) && used.add(id)) }));
      const rest = list.map(i => i.id).filter(id => !used.has(id));
      if (rest.length) groups.push({ title: 'อื่น ๆ', ids: rest });
      arrange(groups, g);
      $('aiOut').textContent = 'จัดหมวดแล้ว (กดย้อนกลับได้)\n' + groups.map(c => `• ${c.title}: ${c.ids.length}`).join('\n');
    }
  } catch (err) {
    $('aiOut').textContent = /[ก-๙]/.test(err.message) ? err.message : 'ติดต่อ AI ไม่ได้ ตรวจค่า AI_URL และอินเทอร์เน็ต';
  }
  buttons.forEach(x => { x.disabled = false; });
};
$('aiPost').onclick = () => {
  const undoSet = {};
  aiQuestions.forEach((q, i) => {
    const key = path('notes', store.newId());
    undoSet[key] = null;
    const [x, y] = toWorld([30 + i * 40, 30 + i * 40]);
    save(store.set(key, { x, y, text: q.slice(0, 280), color: '#e3d0ff', name: 'AI', uid: store.uid }));
  });
  record(undoSet);
  $('ai').close();
};

let wasRunning = false;
function tick() {
  if (!room.meta) return;
  const left = Math.ceil((room.meta.endsAt - store.now()) / 1000);
  const running = room.meta.endsAt > 0 && left > 0;
  $('timer').textContent = running ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : room.meta.endsAt ? 'หมดเวลา' : '';
  $('timer').classList.toggle('low', !!room.meta.endsAt && left <= 30);
  $('timerBtn').textContent = running ? 'หยุดเวลา' : 'เริ่มจับเวลา';
  if (wasRunning && !running && room.meta.endsAt) toast('หมดเวลาแล้ว');
  wasRunning = running;
}
setInterval(tick, 500);

// ---------- แชร์และส่งออก ----------
$('share').onclick = () => {
  const url = `${location.origin}${location.pathname}?room=${code}`;
  const qr = window.qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qrImg').src = qr.createDataURL(8, 16);
  $('link').textContent = url;
  $('qr').showModal();
};
$('close').onclick = () => $('qr').close();
$('copy').onclick = () => navigator.clipboard.writeText($('link').textContent).then(() => { $('copy').textContent = 'คัดลอกแล้ว'; });
$('csv').onclick = () => {
  // กันข้อความที่ Excel จะตีความเป็นสูตร
  const cell = v => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = [['กลุ่ม', 'หมวด', 'ไอเดีย', 'ผู้เสนอ', 'คะแนน', 'รีแอ็กชัน']];
  for (let g = 1; g <= room.meta.groups; g++) {
    const votes = Object.values(room.votes?.['g' + g] || {});
    const reacts = Object.values(room.reactions?.['g' + g] || {});
    Object.entries(room.notes?.['g' + g] || {})
      .filter(([, n]) => !secret(n))
      .map(([id, n]) => {
        const [cx, cy] = centre(n);
        const frame = frames().find(([, x, y, w, h]) => cx >= x && cx <= x + w && cy >= y && cy <= y + h);
        const total = reacts.reduce((sum, u) => sum + Object.keys(u[id] || {}).length, 0);
        return [g, frame?.[0] ?? '', n.text, isHost() ? n.name : author(n), votes.filter(v => v[id]).length, total];
      })
      .sort((a, b) => b[4] - a[4])
      .forEach(r => rows.push(r));
  }
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = `brainstorm ${code}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
