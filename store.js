// 저장소: Firebase(구글 로그인) 또는 체험 모드(이 기기 localStorage). 화면 코드는 같은 함수만 쓴다.
import { FIREBASE_CONFIG } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
let fb = null, uid = null;

export const hasFirebase = !!(FIREBASE_CONFIG && FIREBASE_CONFIG.projectId);

export async function initFirebase(onUser) {
  const [{ initializeApp }, A, F] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(FIREBASE_CONFIG);
  const auth = A.getAuth(app);
  let db; try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() }); } catch { db = F.getFirestore(app); }
  fb = { A, F, auth, db };
  try { await A.getRedirectResult(auth); } catch (e) { console.warn('redirect', e); }
  A.onAuthStateChanged(auth, u => { uid = u ? u.uid : null; onUser(u); });
}
export async function signIn() {
  const p = new fb.A.GoogleAuthProvider();
  try { await fb.A.signInWithPopup(fb.auth, p); }
  catch (e) { if (/popup|cancelled|blocked/i.test(e.code || '')) await fb.A.signInWithRedirect(fb.auth, p); else throw e; }
}
export async function signOutAll() { if (fb && uid) await fb.A.signOut(fb.auth); localStorage.removeItem('gc2_mode'); }

const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const useFb = () => !!(fb && uid);
const col = name => fb.F.collection(fb.db, 'users', uid, name);
const ref = (name, id) => fb.F.doc(fb.db, 'users', uid, name, id);

export async function loadAll() {
  if (!useFb()) return { entries: Object.values(local.get('gc2_entries', {})), settings: local.get('gc2_settings', null) };
  const [snap, s] = await Promise.all([fb.F.getDocs(col('entries')), fb.F.getDoc(ref('meta', 'settings'))]);
  return { entries: snap.docs.map(d => d.data()), settings: s.exists() ? s.data() : null };
}
export async function putEntry(e) {
  if (!useFb()) { const m = local.get('gc2_entries', {}); m[e.id] = e; return local.set('gc2_entries', m); }
  await fb.F.setDoc(ref('entries', e.id), { ...e, updatedAt: fb.F.serverTimestamp() });
}
export async function delEntry(id) {
  if (!useFb()) { const m = local.get('gc2_entries', {}); delete m[id]; local.set('gc2_entries', m); localStorage.removeItem('gc2_img_' + id); return; }
  await fb.F.deleteDoc(ref('entries', id));
  try { await fb.F.deleteDoc(ref('receiptImages', id)); } catch { /* 사진 없는 건 */ }
}
export async function saveSettings(s) {
  if (!useFb()) return local.set('gc2_settings', s);
  await fb.F.setDoc(ref('meta', 'settings'), s);
}
// 영수증 사진은 장부와 따로 저장(목록을 가볍게). 화면에서 열 때만 불러온다.
export async function putImg(id, dataUrl) {
  if (!useFb()) { try { localStorage.setItem('gc2_img_' + id, dataUrl); } catch { throw new Error('이 기기 저장 공간이 가득 찼어요. 로그인하면 서버에 저장돼요.'); } return; }
  await fb.F.setDoc(ref('receiptImages', id), { img: dataUrl });
}
export async function getImg(id) {
  if (!useFb()) return localStorage.getItem('gc2_img_' + id);
  const s = await fb.F.getDoc(ref('receiptImages', id));
  return s.exists() ? s.data().img : null;
}
export const modeLabel = () => useFb() ? '클라우드 저장' : '체험 모드 · 이 기기에만 저장';

// ───────── v2.2 에이전트 입력함: 쓰기 전용·기한 있는 주소. 에이전트는 로그인 없이 '넣기'만 ─────────
// Firestore: inboxes/{code} = { uid, expiresAt, closed, conns }, inboxes/{code}/items/{id}. 규칙은 firestore.rules
const INBOX_KEY = code => 'gc2_inbox_' + code;
export async function createInbox(conns, hours = 24) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  const expiresAt = Date.now() + hours * 3600e3;
  if (!useFb()) { local.set(INBOX_KEY(code), { meta: { expiresAt, closed: false, conns, local: true }, items: {} }); return { code, expiresAt, local: true }; }
  await fb.F.setDoc(fb.F.doc(fb.db, 'inboxes', code), { uid, expiresAt: fb.F.Timestamp.fromMillis(expiresAt), closed: false, conns });
  return { code, expiresAt };
}
export async function closeInbox(code) {
  if (!useFb()) { const b = local.get(INBOX_KEY(code), null); if (b) { b.meta.closed = true; local.set(INBOX_KEY(code), b); } return; }
  await fb.F.updateDoc(fb.F.doc(fb.db, 'inboxes', code), { closed: true });
}
// 사장님 쪽: 내 입력함들에 들어온 항목 전부
export async function myInboxItems() {
  if (!useFb()) {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith('gc2_inbox_')) continue;
      const b = local.get(k, null); for (const it of Object.values(b?.items || {})) out.push({ ...it, inbox: k.slice(10) }); }
    return out;
  }
  const snap = await fb.F.getDocs(fb.F.query(fb.F.collection(fb.db, 'inboxes'), fb.F.where('uid', '==', uid)));
  const lists = await Promise.all(snap.docs.map(async d => (await fb.F.getDocs(fb.F.collection(fb.db, 'inboxes', d.id, 'items'))).docs.map(x => ({ ...x.data(), inbox: d.id }))));
  return lists.flat();
}
export async function delInboxItem(code, id) {
  if (!useFb()) { const b = local.get(INBOX_KEY(code), null); if (b) { delete b.items[id]; local.set(INBOX_KEY(code), b); } return; }
  await fb.F.deleteDoc(fb.F.doc(fb.db, 'inboxes', code, 'items', id));
}
// 에이전트 쪽(로그인 없음): 입력함 열기·넣기·이 입력함에 넣은 것 보기
export async function agentInbox(code) {
  const lb = local.get(INBOX_KEY(code), null);
  if (lb) return { meta: lb.meta, items: Object.values(lb.items) };
  if (!hasFirebase) return null;
  if (!fb) await initFirebase(() => {});
  const m = await fb.F.getDoc(fb.F.doc(fb.db, 'inboxes', code));
  if (!m.exists()) return null;
  const meta = { ...m.data(), expiresAt: m.data().expiresAt.toMillis() };
  let items = [];
  try { items = (await fb.F.getDocs(fb.F.collection(fb.db, 'inboxes', code, 'items'))).docs.map(d => d.data()); } catch { /* 기한 지남 */ }
  return { meta, items };
}
export async function agentPut(code, item) {
  const lb = local.get(INBOX_KEY(code), null);
  if (lb) { lb.items[item.id] = { ...item, createdAt: Date.now() }; return local.set(INBOX_KEY(code), lb); }
  await fb.F.setDoc(fb.F.doc(fb.db, 'inboxes', code, 'items', item.id), { ...item, createdAt: fb.F.serverTimestamp() });
}

// ───────── v2.3: 날짜별 스티커·다이어리 메모 (users/{uid}/days/{YYYY-MM-DD}) ─────────
export async function loadDays() {
  if (!useFb()) return local.get('gc2_days', {});
  const snap = await fb.F.getDocs(col('days'));
  return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
}
export async function putDay(date, d) {
  if (!useFb()) { const m = local.get('gc2_days', {}); if (d) m[date] = d; else delete m[date]; return local.set('gc2_days', m); }
  if (d) await fb.F.setDoc(ref('days', date), d); else await fb.F.deleteDoc(ref('days', date));
}

// ───────── v2.3: 사장님 게시판 (가게콕핏2 사용자끼리, board/{id}) ─────────
export async function listPosts() {
  if (!useFb()) return Object.values(local.get('gc2_board', {})).sort((a, b) => b.createdAt - a.createdAt);
  const snap = await fb.F.getDocs(fb.F.query(fb.F.collection(fb.db, 'board'), fb.F.orderBy('createdAt', 'desc'), fb.F.limit(100)));
  return snap.docs.map(d => ({ ...d.data(), createdAt: d.data().createdAt?.toMillis?.() || Date.now(), mine: d.data().uid === uid }));
}
export async function addPost(p) {
  if (!useFb()) { const m = local.get('gc2_board', {}); m[p.id] = { ...p, uid: 'local', createdAt: Date.now(), mine: true }; return local.set('gc2_board', m); }
  await fb.F.setDoc(fb.F.doc(fb.db, 'board', p.id), { ...p, uid, createdAt: fb.F.serverTimestamp() });
}
export async function delPost(id) {
  if (!useFb()) { const m = local.get('gc2_board', {}); delete m[id]; return local.set('gc2_board', m); }
  await fb.F.deleteDoc(fb.F.doc(fb.db, 'board', id));
}
export const boardShared = () => useFb();
