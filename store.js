// ชั้นเก็บข้อมูล: Firebase Realtime Database หรือโหมดทดลองในเครื่อง
const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';

async function firebaseStore(config) {
  const [{ initializeApp }, A, D] = await Promise.all(
    ['app', 'auth', 'database'].map(n => import(`${SDK}firebase-${n}.js`)));
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = D.getDatabase(app);
  const { user } = await A.signInAnonymously(auth);
  let offset = 0;
  D.onValue(D.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  return {
    uid: user.uid,
    now: () => Date.now() + offset,
    newId: () => D.push(D.ref(db)).key,
    get: path => new Promise((ok, fail) => D.onValue(D.ref(db, path), s => ok(s.val()), fail, { onlyOnce: true })),
    set: (path, value) => D.set(D.ref(db, path), value),
    update: (path, value) => D.update(D.ref(db, path), value),
    watch: (path, cb, onError) => D.onValue(D.ref(db, path), s => cb(s.val()), onError),
  };
}

function demoStore() {
  const KEY = 'brainstorm-demo';
  let uid;
  try {
    uid = sessionStorage.getItem('uid') || crypto.randomUUID().slice(0, 12);
    sessionStorage.setItem('uid', uid);
  } catch { uid = Math.random().toString(36).slice(2, 14); }
  // แต่ละแท็บถือสำเนาของตัวเองแล้วส่งเฉพาะสิ่งที่เปลี่ยน เพื่อไม่ให้เขียนทับกัน
  let tree = {};
  try { tree = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const channel = new BroadcastChannel(KEY);
  const watchers = [];
  const at = path => structuredClone(path.split('/').reduce((n, k) => n?.[k], tree) ?? null);
  const emit = () => watchers.forEach(w => w.cb(at(w.path)));
  const apply = changes => {
    for (const [path, value] of changes) {
      const keys = path.split('/');
      const last = keys.pop();
      let node = tree;
      for (const k of keys) node = node[k] ??= {};
      if (value === null) delete node[last]; else node[last] = value;
    }
    try { localStorage.setItem(KEY, JSON.stringify(tree)); } catch {}
    emit();
  };
  channel.onmessage = e => apply(e.data);
  const write = changes => { channel.postMessage(changes); apply(changes); };
  return {
    demo: true,
    uid,
    now: () => Date.now(),
    newId: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    get: async path => at(path),
    set: async (path, value) => write([[path, value]]),
    update: async (path, value) => write(Object.entries(value).map(([k, v]) => [`${path}/${k}`, v])),
    watch: (path, cb) => { watchers.push({ path, cb }); cb(at(path)); },
  };
}

window.createStore = () =>
  window.FIREBASE_CONFIG?.apiKey ? firebaseStore(window.FIREBASE_CONFIG) : Promise.resolve(demoStore());
