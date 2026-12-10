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
