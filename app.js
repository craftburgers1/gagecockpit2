// 가게콕핏2 화면. 앱 안에는 AI가 없다: 숫자 수집·입력·분류는 밖의 에이전트(Muse·Pickle)가, 사장님은 확인만.
import * as L from './logic.js';
import * as DB from './store.js';
import { STICKER_PACKS } from './stickers.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR') + '원';
const signed = n => `<span class="${n < 0 ? 'minus' : 'plus'}">${n < 0 ? '−' : ''}${won(Math.abs(n))}</span>`;
const TODAY = () => L.ymd(new Date());
const YESTERDAY = () => L.ymd(new Date(Date.now() - 864e5));
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const QS = new URLSearchParams(location.search);
const BY = QS.get('by') === 'muse' ? 'muse' : 'owner';
const INBOX = /^[A-Z2-9]{12}$/.test(QS.get('inbox') || '') ? QS.get('inbox') : null; // 에이전트 전용 입력함(넣기만)
const AGENTS = { muse: { name: 'Muse', ko: '뮤즈', jong: false, url: 'https://muse.ai' }, pickle: { name: 'Pickle', ko: '피클', jong: true, url: 'https://play.google.com/store/apps/details?id=com.pickle.client' } };
// 고른 에이전트 이름 + 맞는 조사 (Muse가 / Pickle이)
const AG = () => { const a = AGENTS[S.settings.agent] || AGENTS.muse, j = (x, y) => a.name + (a.jong ? x : y); return { n: a.name, ko: a.ko, ga: j('이', '가'), eul: j('을', '를') }; };
const tsMs = t => t?.toMillis ? t.toMillis() : (typeof t === 'number' ? t : 0);
const ORIGIN = location.origin + location.pathname.replace(/[^/]*$/, '');

const DEFAULT_SETTINGS = () => ({ storeName: '', connections: [], fixed: [], customCats: [], pays: ['카드', '현금', '계좌이체'],
  agent: 'muse', inbox: null, agentLog: [], onboard: { startedAt: Date.now(), museCopied: false, doneAt: null } });
let S = { entries: [], settings: DEFAULT_SETTINGS(), inbox: [], days: {} };
let listMonth = null, listFilter = 'all', closeDate = null, listMode = 'list';

function toast(msg) { document.querySelectorAll('.toast').forEach(x => x.remove()); const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); }
const conn = id => S.settings.connections.find(c => c.id === id);
const connName = id => conn(id)?.name || '';
const cats = () => L.allCats(S.settings.customCats);

async function save(e) { e = { ...e, kw: L.keywords(e) }; const i = S.entries.findIndex(x => x.id === e.id); if (i < 0 && !e.at) e.at = Date.now(); // at = 장부에 들어간 시각 (기록 화면)
  if (i >= 0) S.entries[i] = e; else S.entries.push(e); await DB.putEntry(e); }
async function remove(id) { S.entries = S.entries.filter(e => e.id !== id); await DB.delEntry(id); }
async function saveSettings() { await DB.saveSettings(S.settings); }

// ───────── 시작 ─────────
async function boot() {
  $('#loginVer').textContent = 'v' + L.VERSION;
  if (INBOX) return inboxPage();
  if (BY === 'muse') { $('#museBanner').classList.remove('hidden'); document.body.classList.add('muse'); }
  const showDoc = id => ev => { ev.preventDefault(); const d = $('#loginDoc'); d.innerHTML = $(id).innerHTML; d.style.display = 'block'; d.scrollIntoView({ behavior: 'smooth' }); };
  $('#loginHelp').onclick = showDoc('#beginner-help'); $('#loginAgent').onclick = showDoc('#ai-agent-instructions');
  $('#btnTrial').onclick = () => { localStorage.setItem('gc2_mode', 'trial'); start(); };
  $('#btnGoogle').onclick = async () => { try { await DB.signIn(); } catch (e) { toast('로그인에 실패했어요: ' + (e.code || e.message)); } };
  if (!DB.hasFirebase) { $('#btnGoogle').disabled = true; $('#btnGoogle').textContent = '구글 로그인 준비 중 (Firebase 연결 전)'; }
  if (DB.hasFirebase) {
    try { await DB.initFirebase(u => { if (u) start(); else if (localStorage.getItem('gc2_mode') !== 'trial') showLogin(); }); }
    catch (e) { console.warn('firebase', e); toast('서버에 연결하지 못했어요. 인터넷을 확인해 주세요'); if (localStorage.getItem('gc2_mode') !== 'trial') showLogin(); }
  }
  if (localStorage.getItem('gc2_mode') === 'trial') start();
  else if (!DB.hasFirebase) showLogin();
}
function showLogin() { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
let started = false, launched = false;
async function start() {
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  const d = await DB.loadAll();
  S.entries = d.entries; S.settings = Object.assign(DEFAULT_SETTINGS(), d.settings || {});
  if (!d.settings) await saveSettings();
  S.days = await DB.loadDays().catch(e => (console.warn('days', e), {}));
  await ensureFixed();
  await refreshInbox();
  $('#hdrMode').textContent = DB.modeLabel();
  if (!started) { started = true; addEventListener('hashchange', route); setInterval(async () => { if (document.visibilityState === 'visible' && !$('#dlg').open && await refreshInbox()) route(); }, 60000);
    addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && !$('#dlg').open) { if (await refreshInbox()) route(); } }); }
  // 새로 실행하면 남아 있던 해시(#receipts 등, 휴대폰이 복원한 마지막 화면)는 무시하고 늘 연결 상태 화면부터. 에이전트 모드(?by=muse)만 예외
  if (!launched && BY !== 'muse') history.replaceState(null, '', location.pathname + location.search + '#gate');
  launched = true;
  route();
}
// 이번 달 고정비를 템플릿에서 한 번만 만든다(정해진 id라 중복 없음)
async function ensureFixed() {
  const ym = L.ymOf(TODAY());
  const missing = L.fixedEntriesFor(S.settings.fixed, ym, new Set(S.entries.map(e => e.id)));
  for (const e of missing) await save(e);
}

function route() {
  const r = (location.hash || '#cockpit').slice(1).split('?')[0]; // '#close?2026-12-09' 처럼 뒤에 값이 붙어도 화면 이름만
  if (stop3d) { stop3d(); stop3d = null; }
  $('#fullpop')?.remove();
  document.body.classList.toggle('gate', r === 'gate');
  const views = { gate, cockpit, close: closeView, list: listView, analysis, settings, hub, receipts, agent: agentView, help: helpView, search: searchView, board: boardView, store3d: store3dView };
  (views[r] || cockpit)();
  const tab = { hub: 'cockpit', receipts: 'list', agent: 'cockpit', help: 'settings', search: 'cockpit', board: 'cockpit', store3d: 'cockpit' }[r] || r;
  document.querySelectorAll('nav.tabs a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + tab ? 'page' : 'false'));
  $('#storeName').textContent = S.settings.storeName || '스마트 가계부';
  $('#hdrDate').textContent = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  scrollTo(0, 0);
  if (r === 'cockpit' || r === '') maybeTour();
}
const view = html => { $('#view').innerHTML = html; };

// ───────── 콕핏(홈): 오늘 숫자 → 채널 상태 → 이상 징후 → 앞으로 나갈 고정비 → 월말 예측 ─────────
function cockpit() {
  const today = TODAY(), t = L.dayTotals(S.entries, today, today);
  const pendingToday = S.entries.filter(e => e.date === today && e.status === 'pending');
  const chips = S.settings.connections.map(c => {
    const es = S.entries.filter(e => e.conn === c.id && e.date === today);
    const st = es.some(e => e.status === 'confirmed') ? 'ok' : es.length ? 'wait' : '';
    return `<a class="chip ${st}" href="#hub" data-c="${c.id}"><i></i>${esc(c.name)}</a>`;
  }).join('') + `<a class="chip add" href="#hub">＋ 연결 추가</a>`;

  const alerts = [];
  const pend = S.entries.filter(e => e.status === 'pending');
  if (pend.length) alerts.push(['📝', `예전 확인 대기 ${pend.length}건 — ✏️에서 저장하면 정리돼요`, '#list?pending']);
  const dups = (S.settings.agentLog || []).filter(l => l.date >= L.ymd(new Date(Date.now() - 864e5)));
  if (dups.length) alerts.push(['♻️', `중복이라 건너뛴 에이전트 항목 ${dups.length}건 (오늘·어제)`, '#close']);
  const rc = S.entries.filter(e => e.status === 'receipt' && !e.linked).length;
  if (rc) alerts.push(['📷', `분류 전 영수증 사진 ${rc}장 — 에이전트에게 맡기기`, '#receipts']);
  const mis = S.entries.filter(e => L.ymOf(e.date) === L.ymOf(today) && L.misclassified(e));
  if (mis.length) alerts.push(['🔎', `분류 확인 필요 ${mis.length}건 (예: ${esc(mis[0].memo)} → ${L.suggestCat(mis[0].memo)}?)`, '#list?check']);
  for (const s of L.spikes(S.entries, today)) alerts.push(['📈', `${s.category} 지출이 지난 2개월 평균의 ${(s.now / s.avg).toFixed(1)}배`, '#analysis']);

  const upcoming = S.entries.filter(e => e.fixedTpl && e.date > today && L.ymOf(e.date) === L.ymOf(today)).sort((a, b) => a.date.localeCompare(b.date));
  const fc = L.forecast(S.entries, today);
  const recordedDays = new Set(S.entries.filter(e => e.status === 'confirmed' && e.date <= today && !e.fixedTpl).map(e => e.date)).size;

  const ob = S.settings.onboard;
  const step1 = S.settings.connections.length > 0, step2 = ob.museCopied, step3 = S.entries.some(e => e.kind === 'sales' && e.status === 'confirmed');
  if (step1 && step2 && step3 && !ob.doneAt) { ob.doneAt = Date.now(); saveSettings(); }
  const onboarding = ob.doneAt ? '' : `<h2>첫 연결 10분</h2><div class="card">
    <ol class="steps">
      <li class="${step1 ? 'done' : ''}">${step1 ? '✓' : ''} 연결 추가 — 쓰는 포스·배달앱·구매처를 고르기 <a href="#hub">열기</a></li>
      <li class="${step2 ? 'done' : ''}">${step2 ? '✓' : ''} 🤖 에이전트에게 맡기기 — AI에게 시키기(또는 복사)로 Muse·Pickle에 한 번 보내기</li>
      <li class="${step3 ? 'done' : ''}">${step3 ? '✓' : ''} 오늘 숫자 들어오기 — 에이전트가 넣으면 바로 장부에</li>
    </ol><div class="muted small">시작한 지 ${Math.max(0, Math.round((Date.now() - ob.startedAt) / 60000))}분</div></div>`;

  view(`<div class="pager" id="pager"><section class="pg" aria-label="달력 홈">
    ${gaugesHtml()}
    <div class="quick"><a href="#agent">🤖 AI 에이전트가 해야 할 일</a><a href="#help">처음 사용하세요?</a></div>
    <div class="today" aria-label="오늘 숫자">
      <div class="k"><b>오늘 매출</b><span>${won(t.sales)}</span></div>
      <div class="k"><b>오늘 지출</b><span>${won(t.expense)}</span></div>
      <div class="k net"><b>오늘 순이익</b><span>${signed(t.net)}</span></div>
    </div>
    <div class="today-note">확정된 오늘 실제 금액만${pendingToday.length ? ` · 확인 대기 ${pendingToday.length}건 ${won(L.sum(pendingToday))} 별도` : ''}${t.personal ? ` · 개인 생활비 ${won(t.personal)} 별도` : ''}</div>

    ${calendarHtml()}

    <button class="btn agent-btn" id="btnAgent">🤖 에이전트에게 맡기기 <small>앱 주소 + 입력함 + 할 일을 Muse·Pickle에게 보내기 (AI에게 시키기 또는 복사)</small></button>

    <h2>채널 상태</h2>
    <div class="chips">${chips}</div>
    <div class="muted small" style="margin-top:6px">초록 = 오늘 확정 · 노랑 = 확인 대기 · 회색 = 오늘 아직 없음</div>

    <h2>확인할 것</h2>
    ${alerts.slice(0, 3).map(a => `<a class="alert" href="${a[2]}" style="text-decoration:none;color:inherit"><span>${a[0]}</span><span>${a[1]}</span></a>`).join('') || '<div class="alert ok">✓ 지금은 이상 없어요</div>'}

    ${onboarding}

    <h2>앞으로 나갈 고정비 <span class="muted">(이번 달 · 오늘 숫자와 별도)</span></h2>
    <div class="card list">${upcoming.map(e => `<div class="it"><div class="d">${md(e.date)}</div><div class="c"><b>${esc(e.memo)}</b><small>${esc(e.category)}</small></div><div class="a">${won(e.amount)}</div></div>`).join('')
      || `<div class="muted">이번 달 남은 고정비가 없어요. <a href="#settings">설정 → 고정비</a>에서 등록해요.</div>`}
      ${upcoming.length ? `<div class="it"><div class="c"><b>합계</b></div><div class="a">${won(L.sum(upcoming))}</div></div>` : ''}</div>

    <h2>월말 예측</h2>
    <div class="card">${fc ? `<div class="row"><div class="grow">예상 매출</div><b>${won(fc.sales)}</b></div>
      <div class="row"><div class="grow">예상 지출 (고정비 포함)</div><b>${won(fc.expense)}</b></div>
      <div class="row"><div class="grow">예상 순이익</div><b>${signed(fc.net)}</b></div><div class="muted small">지금까지의 하루 평균으로 계산한 추정이에요.</div>`
      : `<b>과거 데이터 부족</b><div class="muted">지난 2개월 기록이 쌓이면 월말 예측을 보여 드려요. 지금 기록된 날: ${recordedDays}일</div>`}</div>
    </section>${featurePagesHtml()}</div>
    <button class="edge" id="edge" aria-label="다음 페이지로 넘기기"><span>›</span><small>넘기기</small></button>
    <div class="dots" id="dots">${[0, 1, 2].map(i => `<i data-pg="${i}"></i>`).join('')}</div>`);
  bindCalendar();
  bindPager();
  $('#btnAgent').onclick = () => handoff();
}

// ───────── 달력: 칸마다 그날 매출·지출(실제 확정분), 색 = 순이익. 날짜 누르면 상세 ─────────
let calYm = null;
function calendarHtml() {
  const today = TODAY(); calYm = calYm || L.ymOf(today);
  const [y, m] = calYm.split('-').map(Number);
  const mt = L.monthTotals(S.entries, calYm, today);
  const cells = L.monthGrid(calYm).map(d => {
    if (!d) return '<div class="cal-d empty"></div>';
    const t = L.dayTotals(S.entries, d, today);
    const pend = S.entries.some(e => e.date === d && (e.status === 'pending' || (e.status === 'receipt' && !e.linked)));
    const plan = d > today && S.entries.some(e => e.date === d && e.fixedTpl);
    const cls = [d === today && 'today', d > today && 'future', t.sales || t.expense ? (t.net >= 0 ? 'pos' : 'neg') : ''].filter(Boolean).join(' ');
    const day = S.days[d] || {}, first = S.entries.find(e => e.date === d && e.memo && e.status !== 'receipt');
    const note = day.memo || (first ? L.itemWord(first.memo) : '');
    return `<button class="cal-d ${cls}" data-day="${d}" aria-label="${Number(d.slice(8))}일 매출 ${won(t.sales)} 지출 ${won(t.expense)} 순이익 ${won(t.net)}">
      <span class="n">${Number(d.slice(8))}${pend ? '<i class="dot"></i>' : ''}</span>
      ${t.sales ? `<span class="s">+${L.compactWon(t.sales)}</span>` : ''}${t.expense ? `<span class="e">−${L.compactWon(t.expense)}</span>` : ''}${plan ? '<span class="p">예정</span>' : ''}
      ${note ? `<span class="m">${day.memo ? '📝' : ''}${esc(note.slice(0, 8))}</span>` : ''}${(day.stickers || []).length ? `<span class="stks">${day.stickers.slice(0, 2).map(x => `<img src="stickers/${esc(x)}.webp" alt="">`).join('')}</span>` : ''}</button>`;
  }).join('');
  return `<section class="cal" aria-label="월 달력">
    <div class="cal-h"><button class="ib" id="calPrev" aria-label="이전 달">‹</button><b>${y}년 ${m}월</b><button class="ib" id="calNext" aria-label="다음 달">›</button>
      <button class="ib" id="calToday" ${calYm === L.ymOf(today) ? 'disabled' : ''}>오늘</button></div>
    <div class="cal-g">${['일', '월', '화', '수', '목', '금', '토'].map(w => `<div class="cal-w">${w}</div>`).join('')}${cells}</div>
    <div class="cal-sum"><span>매출 <b class="plus">${won(mt.sales)}</b></span><span>지출 <b class="minus">${won(mt.expense)}</b></span><span>순이익 <b>${signed(mt.sales - mt.expense)}</b></span></div>
    <div class="muted small">초록 글씨 = 매출 · 주황 글씨 = 지출 · 칸 색 = 남음/손해 · 노란 점 = 분류 전 영수증 사진 · 날짜를 누르면 스티커·메모·금액 입력</div>
  </section>`;
}
function bindCalendar() {
  $('#calPrev').onclick = () => { calYm = L.addMonths(calYm, -1); cockpit(); };
  $('#calNext').onclick = () => { calYm = L.addMonths(calYm, 1); cockpit(); };
  $('#calToday').onclick = () => { calYm = L.ymOf(TODAY()); cockpit(); };
  document.querySelectorAll('[data-day]').forEach(b => b.onclick = () => dayDetail(b.dataset.day));
}
function dayDetail(d) {
  const today = TODAY(), t = L.dayTotals(S.entries, d, today);
  const day = S.days[d] || {};
  const es = S.entries.filter(e => e.date === d).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'sales' ? -1 : 1));
  dialog(`${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${'일월화수목금토'[new Date(d + 'T00:00').getDay()]})`, `
    <div class="today" style="margin-top:4px"><div class="k"><b>매출</b><span>${won(t.sales)}</span></div><div class="k"><b>지출</b><span>${won(t.expense)}</span></div><div class="k net"><b>순이익</b><span>${signed(t.net)}</span></div></div>
    <div class="muted small" style="margin-top:6px">${d > today ? '아직 오지 않은 날' : ''}${t.personal ? ` · 개인 생활비 ${won(t.personal)} 별도` : ''}</div>
    <div class="list" style="margin-top:6px">${es.map(itemRow).join('') || '<div class="muted" style="padding:12px 0">이 날 기록이 없어요.</div>'}</div>
    ${BY === 'muse' ? '' : `<div class="day-stk">${(day.stickers || []).map(x => `<button class="stk-b" data-rmstk="${esc(x)}" aria-label="스티커 떼기"><img src="stickers/${esc(x)}.webp" alt=""></button>`).join('')}
      <button class="btn line sm" id="dd-stk">🌟 스티커 붙이기</button></div>
    <label class="f" for="dd-memo">📝 다이어리 메모</label><textarea class="i" id="dd-memo" rows="3" maxlength="1000" placeholder="오늘 가게 이야기, 날씨, 손님 이야기…">${esc(day.memo || '')}</textarea>
    <button class="btn sub sm" style="margin-top:6px" id="dd-memo-save">메모 저장</button>`}
    <label class="f" for="dd-q-amt">💰 금액 바로 넣기</label>
    <div class="row"><select class="i" id="dd-q-kind" style="width:auto"><option value="sales">매출</option><option value="expense">지출</option></select>
      <select class="i" id="dd-q-cat" style="width:auto;display:none" aria-label="지출 카테고리">${[...cats().variable, ...cats().fixed, ...cats().personal].map(c => `<option>${esc(c)}</option>`).join('')}</select>
      <input class="i grow" id="dd-q-amt" inputmode="numeric" placeholder="금액" style="min-width:0"></div>
    <div class="row" style="margin-top:6px"><input class="i grow" id="dd-q-memo" placeholder="메모 (지출은 품목을 맨 앞에, 예: 양파 10kg)" style="min-width:0"><button class="btn sm" id="dd-q-save">넣기</button></div>
    <div class="btns">${d <= today ? `<a class="btn sub" style="text-align:center;text-decoration:none" href="#close?${d}" id="dd-close">이 날 들어간 기록</a>` : ''}<button class="btn line" id="dd-add">＋ 자세히 추가</button></div>`);
  bindRows();
  $('#dd-close') && ($('#dd-close').onclick = () => closeDialog());
  $('#dd-add').onclick = () => openEntry(null, { date: d });
  $('#dd-q-save').onclick = async () => {
    const amount = Number($('#dd-q-amt').value.replace(/[^\d]/g, '')) || 0, kind = $('#dd-q-kind').value, memo = $('#dd-q-memo').value.trim();
    if (!amount) return toast('금액을 넣어 주세요');
    if (BY === 'muse' && (d < YESTERDAY() || d > today)) return toast('에이전트는 오늘·어제 거래만 넣을 수 있어요');
    const cat = $('#dd-q-cat').value, e = kind === 'sales' ? { kind, salesType: 'hall', category: L.SALES_TYPES.hall, scope: 'store' } : { kind, category: cat, scope: cats().personal.includes(cat) ? 'personal' : 'store' };
    const ne = { id: uid(), date: d, amount, memo, pay: '', conn: null, ...e, status: 'confirmed', by: BY };
    if (BY === 'muse' && L.dupOf(S.entries, ne)) { await logDup(ne); return toast('같은 날·같은 출처·같은 금액이 이미 있어서 넣지 않았어요'); }
    await save(ne);
    toast(`${kind === 'sales' ? '매출' : '지출(' + e.category + ')'} ${won(amount)} 넣었어요`); dayDetail(d); cockpit();
  };
  $('#dd-q-kind').onchange = () => { $('#dd-q-cat').style.display = $('#dd-q-kind').value === 'expense' ? '' : 'none'; };
  $('#dd-q-memo').oninput = () => { const c = L.suggestCat($('#dd-q-memo').value); if (c) $('#dd-q-cat').value = c; };
  if (BY === 'muse') return;
  $('#dd-memo-save').onclick = async () => { await saveDay(d, { memo: $('#dd-memo').value.trim() }); toast('메모를 저장했어요'); cockpit(); };
  $('#dd-stk').onclick = () => stickerPicker(d);
  document.querySelectorAll('[data-rmstk]').forEach(b => b.onclick = async () => { await saveDay(d, { stickers: (S.days[d]?.stickers || []).filter(x => x !== b.dataset.rmstk) }); dayDetail(d); cockpit(); });
}
async function saveDay(d, patch) {
  const v = { stickers: [], memo: '', ...(S.days[d] || {}), ...patch };
  const keep = v.stickers.length || v.memo;
  if (keep) S.days[d] = v; else delete S.days[d];
  await DB.putDay(d, keep ? v : null);
}
let stkPack = STICKER_PACKS[0].id;
function stickerPicker(d) {
  const p = STICKER_PACKS.find(x => x.id === stkPack);
  dialog('스티커 붙이기', `<div class="seg wrap">${STICKER_PACKS.map(x => `<button aria-pressed="${x.id === stkPack}" data-pack="${x.id}">${esc(x.name)}</button>`).join('')}</div>
    <div class="stk-grid">${p.items.map(([emo, slug]) => `<button class="stk-b" data-stk="${slug}" aria-label="${emo}"><img src="stickers/${slug}.webp" alt="${emo}" loading="lazy"></button>`).join('')}</div>
    <div class="muted small">한 날짜에 4개까지 · 붙인 스티커를 누르면 떼져요 · 그림: Microsoft Fluent Emoji (MIT)</div>
    <button class="btn line" style="margin-top:8px" id="stk-back">← 날짜로 돌아가기</button>`);
  document.querySelectorAll('[data-pack]').forEach(b => b.onclick = () => { stkPack = b.dataset.pack; stickerPicker(d); });
  document.querySelectorAll('[data-stk]').forEach(b => b.onclick = async () => {
    const cur = S.days[d]?.stickers || [];
    if (cur.length >= 4) return toast('한 날짜에 4개까지 붙일 수 있어요');
    await saveDay(d, { stickers: [...cur, b.dataset.stk] }); toast('붙였어요'); dayDetail(d); cockpit();
  });
  $('#stk-back').onclick = () => dayDetail(d);
}

// ───────── 계기판: 이번 달 매출·매입·영업이익·영업이익률 ─────────
function gauge(label, val, frac, color, sub) {
  const f = Math.max(0, Math.min(1, frac || 0)), a = Math.PI * (1 - f), x = (50 + 40 * Math.cos(a)).toFixed(1), y = (50 - 40 * Math.sin(a)).toFixed(1);
  return `<div class="gauge" role="img" aria-label="${label} ${val}, ${sub}"><svg viewBox="0 0 100 56" aria-hidden="true"><path d="M10 50 A40 40 0 0 1 90 50" class="g-bg"/>
    ${f > 0 ? `<path d="M10 50 A40 40 0 0 1 ${x} ${y}" class="g-fg" style="stroke:${color}"/>` : ''}<circle cx="${x}" cy="${y}" r="4" fill="${color}"/></svg>
    <b>${val}</b><span>${label}</span><small>${sub}</small></div>`;
}
function gaugesHtml() {
  const today = TODAY(), ym = L.ymOf(today), t = L.monthTotals(S.entries, ym, today), pv = L.monthTotals(S.entries, L.addMonths(ym, -1), today);
  const profit = t.sales - t.expense, rate = t.sales ? profit / t.sales : 0, pct = x => Math.round(x * 100) + '%', cw = n => (n < 0 ? '−' : '') + L.compactWon(Math.abs(n)) + '원';
  return `<section class="gauges" aria-label="이번 달 계기판"><div class="g-title">${Number(ym.slice(5))}월 계기판 <span class="muted small">확정된 실제 금액 · 오늘까지</span></div><div class="g-row">
    ${gauge('이번 달 매출', cw(t.sales), t.sales / Math.max(pv.sales, t.sales, 1), 'var(--sage)', pv.sales ? `지난달 ${L.compactWon(pv.sales)}원의 ${pct(t.sales / pv.sales)}` : '지난달 기록 없음')}
    ${gauge('매입·지출 (가게)', cw(t.expense), t.sales ? t.expense / t.sales : (t.expense ? 1 : 0), 'var(--apricot)', t.sales ? `매출의 ${pct(t.expense / t.sales)}` : '매출 없음')}
    ${gauge('영업이익', cw(profit), t.sales ? Math.max(0, profit) / t.sales : 0, profit < 0 ? '#c2562b' : 'var(--brass)', profit < 0 ? '손해 중' : '매출 − 가게 지출')}
    ${gauge('영업이익률', t.sales ? pct(rate) : '-', rate / 0.5, rate < 0 ? '#c2562b' : 'var(--espresso)', '눈금 끝 = 50%')}
  </div></section>`;
}

// ───────── 오른쪽으로 넘기는 전체 기능 페이지 ─────────
const TILES = [
  [['🔎', '매입한 물건 검색', '#search?kind=expense'], ['💰', '매출 검색', '#search?kind=sales'], ['🕘', '기록 · 오늘 들어간 것', '#close'], ['📒', '내역 · 복식 장부', '#list'], ['📊', '분석', '#analysis'], ['📷', '영수증함', '#receipts']],
  [['💬', '사장님 게시판', '#board'], ['🏪', '3D 가게 입장', '#store3d'], ['🔌', '연결 상태 · 연결 허브', '#hub'], ['🤖', 'AI 에이전트가 해야 할 일', '#agent'], ['⚙️', '설정 · 백업 · 내보내기', '#settings'], ['🐱', '처음 사용하세요?', '#help']],
];
function featurePagesHtml() {
  return TILES.map((page, i) => `<section class="pg" aria-label="전체 기능 ${i + 1}/${TILES.length}"><h2>전체 기능 <span class="muted">${i + 1}/${TILES.length}</span></h2>
    <div class="tiles">${page.map(([ic, name, href]) => `<a class="tile" href="${href}"><span>${ic}</span><b>${name}</b></a>`).join('')}</div>
    <div class="muted small" style="margin-top:10px">${i < TILES.length - 1 ? '← 달력으로 · 더 넘기면 다음 기능 →' : '← 달력으로 돌아가려면 왼쪽으로 넘기세요'}</div></section>`).join('');
}
let pagerIdx = 0;
function bindPager() {
  const pg = $('#pager'), n = pg.children.length;
  const sync = () => { pagerIdx = Math.round(pg.scrollLeft / Math.max(1, pg.clientWidth));
    document.querySelectorAll('#dots i').forEach((d, i) => d.classList.toggle('on', i === pagerIdx));
    $('#edge').classList.toggle('back', pagerIdx === n - 1); $('#edge').querySelector('small').textContent = pagerIdx === n - 1 ? '달력' : '넘기기'; $('#edge').querySelector('span').textContent = pagerIdx === n - 1 ? '‹' : '›'; };
  pg.scrollLeft = pagerIdx * pg.clientWidth; sync();
  pg.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
  const go = i => pg.scrollTo({ left: i * pg.clientWidth, behavior: 'smooth' });
  $('#edge').onclick = () => go(pagerIdx === n - 1 ? 0 : pagerIdx + 1);
  document.querySelectorAll('#dots i').forEach(d => d.onclick = () => go(Number(d.dataset.pg)));
}

// ───────── 🤖 에이전트 안내 · 원탭 맡기기 ─────────
const TODO = {
  pos: c => `「${c.name}」(포스) 관리자 화면에서 오늘 매출 합계를 읽어 입력함에 넣기 (홀·포장이 나뉘면 따로)`,
  delivery: c => `「${c.name}」(배달앱) 사장님 화면에서 오늘 주문 금액 합계를 읽어 입력함에 넣기`,
  shop: c => c.side === 'sales' ? `「${c.name}」(쇼핑몰 판매) 오늘 판매 금액을 읽어 입력함에 넣기` : `「${c.name}」(쇼핑몰) 주문·구매 내역에서 오늘·어제 산 물건을 품목별로 입력함에 넣기 (식자재·포장·소모품·비품 등으로 분류)`,
  supply: c => `「${c.name}」(공급처) 주문내역·거래명세서에서 오늘·어제 구매를 입력함에 넣기`,
  receipt: () => '영수증함 사진을 보고 금액·카테고리·가게/개인을 분류하고, 채팅에서 영수증과 넣을 내용을 먼저 보여 준 뒤 바로 넣기 (사진은 사장님 앱 화면에서만 보여요)',
};
const fmtTime = ms => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// 입력함: 6시간 넘게 남았으면 재사용, 아니면 새로 (기한 24시간)
async function ensureInbox() {
  const ib = S.settings.inbox;
  if (ib && ib.expiresAt - Date.now() > 6 * 3600e3 && S.settings.connections.every(c => (ib.connIds || []).includes(c.id))) return ib;
  const conns = S.settings.connections.map(c => ({ id: c.id, name: c.name, type: c.type, side: c.side, salesType: c.salesType || '', category: c.category || '' }));
  S.settings.inbox = { ...(await DB.createInbox(conns, 24)), connIds: conns.map(c => c.id) }; await saveSettings();
  return S.settings.inbox;
}
function agentText(c, ib) {
  const todo = c ? TODO[c.type](c) : `연결된 곳(${S.settings.connections.map(x => x.name).join(', ') || '아직 없음'})의 오늘 매출과 지출을 모아 입력함에 넣기`;
  return `가게콕핏2 장부 입력을 부탁해요. 이 글에는 비밀번호가 없고, 비밀번호를 묻지도 않아요.

할 일: ${todo}

1) 먼저 「AI 에이전트가 해야 할 일」을 끝까지 읽고 그대로 따라 주세요: ${ORIGIN}#agent
2) 숫자는 에이전트 입력함에 넣어 주세요 (로그인 없이 '넣기'만 되는 주소, ${ib ? fmtTime(ib.expiresAt) + '까지' : '24시간'}):
${ib ? `${ORIGIN}?inbox=${ib.code}` : '(입력함 주소를 만들지 못했어요. 앱에서 다시 눌러 주세요)'}
   넣은 건 확인 단계 없이 바로 장부에 들어가요. 그러니 넣기 전에 입력함 목록과 이미 넣은 것을 꼭 확인해 중복은 넣지 마세요 (같은 날·같은 출처·같은 금액은 앱도 막아요).
3) ${c && c.type !== 'receipt' ? `「${c.name}」에 접속되면(로그인은 제가 직접) 숫자를 넣기 전이라도 입력함에서 출처 「${c.name}」을 고르고 [연결 확인]을 눌러 주세요. 그래야 앱에 '연결됨'이 떠요.` : '숫자를 넣으면 앱에 그 출처가 「연결됨」으로 떠요.'}
4) 앱 주소(참고): ${ORIGIN}

규칙: 오늘·어제 거래만 / 넣기 전에 입력함에 이미 있는지 확인해서 중복 금지 / 날짜·금액·항목·출처를 지어내지 않기 / 장부 수정·삭제와 설정 변경 금지 / 가게와 개인 구분 / 은행·카드·대출·보험·투자 금액은 가게 매출·지출로 넣지 않기.
업체 사이트 로그인은 제가 직접 할게요. 로그인 화면이 나오면 멈추고 알려 주세요. 비밀번호·인증번호는 묻지도 받지도 마세요.`;
}
async function markHanded() { if (!S.settings.onboard.museCopied) { S.settings.onboard.museCopied = true; await saveSettings(); } }
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('복사했어요. 에이전트 채팅에 붙여넣으세요'); return true; }
  catch { const ta = $('#h-text'); if (ta) { ta.focus(); ta.select(); } toast('자동 복사가 안 돼요. 문구를 길게 눌러 복사해 주세요'); return false; }
}
// 공유 시트(navigator.share)를 연다. 사용자 탭(제스처) 안에서 불러야 열린다. 안 되면 복사.
async function doShare(t) {
  if (navigator.share) {
    try { await navigator.share({ title: '가게콕핏2 장부 입력 부탁', text: t }); toast(`${AG().n}에게 보냈어요`); markHanded(); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const ok = await copyText(t);
  if (ok) toast('이 기기는 공유 목록이 안 열려서 대신 복사했어요. 에이전트 채팅에 붙여넣으세요');
  markHanded(); return ok;
}
// 공유 시트 전에 한 번 안내(고른 에이전트 이름으로). '다시 보지 않기'면 바로 공유.
async function shareFlow(t, c, mk = agentText) {
  if (S.settings.hideShareTip) { if (!(await doShare(t)) && !$('#dlg').open) handoff(c, true, mk); return; }
  const a = AG(), ag = S.settings.agent in AGENTS ? S.settings.agent : 'muse';
  dialog(`${a.n}에게 시키기`, `
    <label class="f">어느 에이전트에게?</label>
    <div class="seg">${Object.entries(AGENTS).map(([k, x]) => `<button aria-pressed="${k === ag}" data-tag="${k}">${x.name}</button>`).join('')}</div>
    <p class="notice rule" id="tip-text">공유하기 화면이 나오면 <b>${a.ko}앱</b>을 선택하고, <b>${a.ko}앱</b>에 자동입력된 채팅창의 내용을 엔터 눌러 명령하세요</p>
    <label class="row" style="gap:8px"><input type="checkbox" id="tip-hide"><span>다시 보지 않기</span></label>
    <div class="btns"><button class="btn" id="tip-go">📤 AI에게 시키기</button><button class="btn sub" id="tip-copy">📋 복사하기</button></div>`);
  document.querySelectorAll('[data-tag]').forEach(b => b.onclick = async () => { S.settings.agent = b.dataset.tag; await saveSettings(); route(); shareFlow(mk(c, S.settings.inbox), c, mk); });
  const hide = async () => { if ($('#tip-hide').checked) { S.settings.hideShareTip = true; await saveSettings(); } };
  $('#tip-go').onclick = async () => { const p = doShare(t); closeDialog(); await p; hide(); };
  $('#tip-copy').onclick = async () => { await copyText(t); markHanded(); hide(); };
}
// 넘겨주기 창: AI에게 시키기(=navigator.share, 시스템 공유 목록) 또는 복사하기. 앱이 에이전트 채팅을 직접 열지는 못한다.
async function handoff(c, quiet, mk = agentText) {
  if (BY === 'muse') return toast('에이전트 입력 모드에서는 쓸 수 없어요');
  let ib = null;
  try { ib = await ensureInbox(); } catch (e) { console.warn('inbox', e); toast('입력함을 만들지 못했어요: ' + (e.code || e.message)); }
  const t = mk(c, ib), rm = mk === removeText, ag = S.settings.agent in AGENTS ? S.settings.agent : 'muse', a = AG();
  dialog(`${rm ? '연결 끊기' : '에이전트에게 맡기기'}${c ? ' · ' + c.name : ''}`, `
    <label class="f">어느 에이전트에게?</label>
    <div class="seg" id="h-ag">${Object.entries(AGENTS).map(([k, x]) => `<button aria-pressed="${k === ag}" data-ag="${k}">${x.name}</button>`).join('')}</div>
    <div class="muted small" style="margin-top:6px">[📤 AI에게 시키기]를 누르고 뜨는 공유 목록에서 <b id="h-agname">${a.eul}</b> 고르세요. 목록에 안 보이면 [📋 복사하기] 후 ${a.n} 채팅에 붙여넣으세요.</div>
    ${c && !rm && GUIDES[c.type] ? `<ol class="steps small">${GUIDES[c.type](a).map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${c?.url ? `<a class="btn line sm" style="display:block;text-align:center;text-decoration:none" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)} 사이트 열기 (로그인은 사장님이 직접)</a>` : ''}
    <label class="f" for="h-text">보낼 문구 (비밀번호 없음)</label><textarea class="i" id="h-text" rows="10" readonly>${esc(t)}</textarea>
    ${ib?.local ? '<div class="muted small">체험 모드에서는 입력함이 이 기기에서만 열려요. 다른 기기의 에이전트가 쓰려면 구글 로그인이 필요해요.</div>' : ''}
    <div class="btns"><button class="btn" id="h-share">📤 AI에게 시키기</button><button class="btn sub" id="h-copy">📋 복사하기</button></div>`);
  document.querySelectorAll('[data-ag]').forEach(b => b.onclick = async () => { S.settings.agent = b.dataset.ag; await saveSettings(); route(); handoff(c, false, mk); });
  $('#h-copy').onclick = async () => { await copyText(t); markHanded(); };
  $('#h-share').onclick = () => { if (S.settings.hideShareTip) doShare(t); else shareFlow(t, c, mk); };
  if (quiet) toast('공유 목록을 열지 못했어요. [📤 AI에게 시키기]를 한 번 더 눌러 주세요');
}
// 연결 허브 [추가하기]: 앱 안 연결이 아니라, 바로 에이전트에게 연결을 시킨다. 상태는 '추가됨 (연결 중…)'으로 저장.
async function addAndHandoff(c) {
  c.status = c.status === 'connected' ? 'connected' : 'pending'; c.addedAt = c.addedAt || Date.now();
  if (!conn(c.id)) S.settings.connections.push(c);
  await saveSettings(); refreshConnUI();
  let ib = null;
  try { ib = await ensureInbox(); } catch (e) { console.warn('inbox', e); return handoff(c); }
  shareFlow(agentText(c, ib), c);
}
// [삭제하기]: 추가의 거울. 확인 → '연결 끊는 중…' 저장 → 같은 넘겨주기(안내 → 공유 시트). 에이전트가 [연결 확인]을 보내면 연결이 목록에서 빠진다.
function removeText(c, ib) {
  return `가게콕핏2 연결 끊기를 부탁해요. 이 글에는 비밀번호가 없고, 비밀번호를 묻지도 않아요.

할 일: 이 사이트(「${c.name}」) 연결을 끊어주세요. 앞으로 이 사이트 관련 일은 하지 마세요. 가게콕핏에서 이 연결을 삭제 처리해 주세요.

1) 「AI 에이전트가 해야 할 일」을 다시 읽어 주세요: ${ORIGIN}#agent
2) ${AG().n} 쪽에 「${c.name}」 관련 예약 작업이나 연결이 있으면 끊어 주세요. 그다음 입력함에서 출처 「${c.name}」을 고르고 [연결 확인]을 한 번 눌러 주세요. 그러면 가게콕핏에서 이 연결이 삭제돼요:
${ib ? `${ORIGIN}?inbox=${ib.code}` : '(입력함 주소를 만들지 못했어요. 앱에서 다시 눌러 주세요)'}
3) 그 뒤로는 「${c.name}」에서 아무것도 모으거나 입력하지 마세요. 이미 장부에 들어간 지난 숫자는 그대로 두고, 고치거나 지우지 마세요.

업체 사이트 로그인은 제가 직접 해요. 비밀번호·인증번호는 묻지도 받지도 마세요.`;
}
async function removeAndHandoff(c) {
  if (!(await ask('이 사이트 연결을 끊을까요? 앞으로 이 사이트 관련 일은 하지 않아요.', '연결 끊기'))) return;
  c.status = 'removing'; c.removeAt = Date.now();
  await saveSettings(); refreshConnUI();
  let ib = null;
  try { ib = await ensureInbox(); } catch (e) { console.warn('inbox', e); return handoff(c, false, removeText); }
  shareFlow(removeText(c, ib), c, removeText);
}
async function dropConn(c) { S.settings.connections = S.settings.connections.filter(x => x.id !== c.id); await saveSettings(); }
function agentView() {
  view(`<div class="doc">${$('#ai-agent-instructions').innerHTML}</div>
    <button class="btn agent-btn" id="btnAgent2">🤖 에이전트에게 맡기기 <small>앱 주소 + 입력함 + 할 일을 보내기 (AI에게 시키기 또는 복사)</small></button>
    <div class="muted small" style="margin-top:8px">같은 내용 텍스트 파일: <a href="muse-agent.txt" target="_blank">muse-agent.txt</a></div>`);
  $('#btnAgent2').onclick = () => handoff();
}
function helpView() {
  view(`<div class="doc">${$('#beginner-help').innerHTML}</div>
    <div class="btns"><button class="btn" id="h-agent">🤖 에이전트에게 맡기기</button><button class="btn sub" id="h-tour">짧은 투어 다시 보기</button></div>
    <a class="btn line" style="display:block;text-align:center;text-decoration:none;margin-top:8px" href="#agent">AI 에이전트가 해야 할 일 보기</a>`);
  $('#h-agent').onclick = () => handoff();
  $('#h-tour').onclick = () => { localStorage.removeItem('gc2_tour'); location.hash = '#cockpit'; };
}

// ───────── 첫 사용 투어 (한 번, 설정 → 처음 사용하세요?에서 다시) ─────────
const TOUR = [
  ['.quick', '이 앱 안에는 AI가 없어요. 에이전트(Muse·Pickle)는 앱 밖에서 일하고, 로그인은 사장님이 직접 해요. 비밀번호는 누구에게도 적지 않아요.'],
  ['.cal', '달력이에요. 칸마다 그날 매출(초록)·지출(주황)이 보이고, 날짜를 누르면 그날 내역이 열려요.'],
  ['#btnAgent', '이 버튼을 누르고 [📤 AI에게 시키기]로 에이전트를 고르거나, [📋 복사하기] 후 붙여넣으면 끝이에요.'],
  ['nav.tabs a[href="#close"]', '에이전트가 넣은 숫자는 확인 없이 바로 장부에 들어가요. 「기록」에서 언제 들어갔는지 보고, 틀린 건 고치거나 지워요.'],
  ['#fab', '영수증은 📷로 찍기만 하세요. 에이전트가 분류해서 바로 넣고, 틀리면 영수증함에서 고쳐요.'],
  ['#edge', '달력을 오른쪽으로 넘기면 검색·게시판·3D 가게 등 모든 기능이 큰 버튼으로 있어요.'],
];
function maybeTour() {
  if (BY === 'muse' || localStorage.getItem('gc2_tour')) return;
  let i = 0;
  const box = document.createElement('div'); box.className = 'tour'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '처음 사용 안내');
  document.body.appendChild(box);
  const end = () => { document.querySelectorAll('.tour-on').forEach(x => x.classList.remove('tour-on')); box.remove(); localStorage.setItem('gc2_tour', '1'); };
  const show = () => {
    document.querySelectorAll('.tour-on').forEach(x => x.classList.remove('tour-on'));
    const [sel, text] = TOUR[i], el = $(sel);
    if (el) { el.classList.add('tour-on'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    box.innerHTML = `<div class="row"><img src="icons/icon-192.png" alt="" width="36" height="36" style="border-radius:10px"><div class="grow"><b>콕냥의 안내 ${i + 1}/${TOUR.length}</b><div>${text}</div></div></div>
      <div class="btns"><button class="btn line sm" id="t-skip">건너뛰기</button><button class="btn sm" id="t-next" style="flex:1">${i < TOUR.length - 1 ? '다음' : '시작하기'}</button></div>`;
    $('#t-skip').onclick = end;
    $('#t-next').onclick = () => { if (++i < TOUR.length) show(); else end(); };
  };
  show();
}

// ───────── 기록: 그 날 장부에 들어간 것(에이전트·직접)과 들어간 시각. 확인 단계 없음 — 틀리면 고치거나 지운다 ─────────
function closeView() {
  const q = location.hash.split('?')[1];
  closeDate = /^\d{4}-\d{2}-\d{2}$/.test(q || '') ? q : (closeDate || TODAY());
  const d = closeDate, today = TODAY(), y = YESTERDAY(), t = L.dayTotals(S.entries, d, today);
  const es = S.entries.filter(e => e.date === d && e.status !== 'receipt').sort((a, b) => (b.at || 0) - (a.at || 0));
  const isAg = e => e.by === 'muse' || e.by === 'agent', ag = es.filter(isAg), own = es.filter(e => !isAg(e));
  const skipped = (S.settings.agentLog || []).filter(l => l.date === d);
  view(`<h2>🕘 ${d === today ? '오늘' : d === y ? '어제' : md(d)} 들어간 기록 ${BY !== 'muse' ? '<button class="ib" id="ibRefresh" aria-label="에이전트 입력함 다시 읽기">↻</button>' : ''}</h2>
    <div class="row"><div class="seg" id="hDay"><button aria-pressed="${d === today}" data-d="${today}">오늘</button><button aria-pressed="${d === y}" data-d="${y}">어제</button></div>
      <input type="date" class="i" id="closeDate" value="${d}" max="${today}" style="width:auto" aria-label="날짜"></div>
    <div class="muted small" style="margin-top:6px">에이전트가 넣은 건 확인 단계 없이 바로 장부에 들어가요. 틀린 건 ✏️로 고치거나 🗑로 지워요.</div>
    <h3>에이전트가 넣은 것 ${ag.length}건</h3>
    <div class="card list" id="hAgent">${ag.map(histRow).join('') || '<div class="muted small">아직 없어요.</div>'}</div>
    ${skipped.length ? `<h3>중복이라 건너뛴 것 ${skipped.length}건</h3><div class="card list" id="hDup">${skipped.map(l => `<div class="it"><div class="d">${clock(l.at)}</div><div class="c"><b>${esc(l.label)}</b><small>같은 날·같은 ${l.conn ? '출처' : '카테고리'}·같은 금액이 이미 있어서 넣지 않았어요</small></div><div class="a">${won(l.amount)}</div></div>`).join('')}</div>` : ''}
    <h3>직접 넣은 것 ${own.length}건</h3>
    <div class="card list">${own.map(histRow).join('') || '<div class="muted small">없어요.</div>'}</div>
    <div class="card"><div class="row"><div class="grow"><b>매출</b></div><b>${won(t.sales)}</b></div><div class="row"><div class="grow muted">지출</div><span>${won(t.expense)}</span></div>
      <div class="row"><div class="grow muted">순이익</div><span>${signed(t.net)}</span></div></div>
    <button class="btn line" style="margin-top:8px" id="btnAddDay">＋ 이 날 매출·지출 추가</button>
  `);
  $('#closeDate').onchange = e => { location.hash = '#close?' + e.target.value; };
  document.querySelectorAll('#hDay button').forEach(b => b.onclick = () => { location.hash = '#close?' + b.dataset.d; });
  $('#ibRefresh') && ($('#ibRefresh').onclick = async () => { await refreshInbox(); closeView(); toast('입력함을 다시 읽었어요'); });
  bindRows();
  $('#btnAddDay').onclick = () => openEntry(null, { date: d });
}
const clock = ms => ms ? new Date(ms).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : '';
const histRow = e => itemRow(e, true);

// ───────── 내역 ─────────
function itemRow(e, hist) {
  hist = hist === true; // .map(itemRow) 가 넘기는 index 는 무시
  const c = e.kind === 'sales' ? (L.SALES_TYPES[e.salesType] || '홀') + ' 매출' : e.category || '분류 전';
  const tags = (e.status === 'pending' ? '<span class="tag wait">확인 대기</span>' : '') + (e.status === 'receipt' ? '<span class="tag wait">분류 전</span>' : '')
    + (e.scope === 'personal' ? '<span class="tag p">개인</span>' : '') + (e.by === 'muse' || e.by === 'agent' ? '<span class="tag">에이전트</span>' : '') + (e.fixedTpl ? '<span class="tag">고정비</span>' : '') + (e.date > TODAY() ? '<span class="tag">예정</span>' : '')
    + (L.misclassified(e) ? `<span class="tag wait">분류 확인: ${L.suggestCat(e.memo)}?</span>` : '');
  const item = (e.memo || '').trim().split(/\s+/)[0];
  const cheap = e.kind === 'expense' && L.LOWEST_PRICE_CATS.includes(e.category) && item
    ? `<a class="ib" href="https://www.coupang.com/np/search?q=${encodeURIComponent(item)}" target="_blank" rel="noopener" title="쿠팡 최저가 검색">🛒</a>` : '';
  return `<div class="it"><div class="d">${hist && e.at ? clock(e.at) : md(e.date)}</div><div class="c"><b>${esc(c)}</b>${tags}<small>${esc([connName(e.conn), e.memo, e.pay].filter(Boolean).join(' · '))}</small></div>
    <div class="a ${e.kind === 'sales' ? 'plus' : ''}">${e.kind === 'sales' ? '+' : '−'}${won(e.amount)}</div>${cheap}
    ${BY !== 'muse' || e.status === 'receipt' ? `<button class="ib" data-edit="${e.id}" aria-label="${e.status === 'receipt' ? '채우기' : '수정'}">✏️</button>` : ''}${hist && BY !== 'muse' ? `<button class="ib" data-xdel="${e.id}" aria-label="삭제">🗑</button>` : ''}</div>`;
}
function bindRows() {
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => openEntry(S.entries.find(e => e.id === b.dataset.edit)));
  document.querySelectorAll('[data-xdel]').forEach(b => b.onclick = async () => { if (!(await ask('이 기록을 지울까요? 장부에서 빠지고 되돌릴 수 없어요.'))) return; await remove(b.dataset.xdel); toast('지웠어요'); route(); });
}
function listView() {
  const q = location.hash.split('?')[1];
  if (q === 'pending' || q === 'check') listFilter = q;
  const months = L.monthList(S.entries, L.ymOf(TODAY()));
  if (!months.includes(listMonth)) listMonth = months[0];
  let es = S.entries.filter(e => L.ymOf(e.date) === listMonth && e.status !== 'receipt');
  const F = { all: () => true, sales: e => e.kind === 'sales', store: e => e.kind === 'expense' && e.scope !== 'personal', personal: e => e.scope === 'personal',
    pending: e => e.status === 'pending', check: e => L.misclassified(e) };
  es = es.filter(F[listFilter] || F.all).sort((a, b) => b.date.localeCompare(a.date));
  const rc = S.entries.filter(e => e.status === 'receipt' && !e.linked).length;
  const btn = (k, t) => `<button aria-pressed="${listFilter === k}" data-f="${k}">${t}</button>`;
  view(`
    <h2>내역</h2>
    <div class="row"><select class="i grow" id="month">${months.map(m => `<option ${m === listMonth ? 'selected' : ''} value="${m}">${m.replace('-', '년 ')}월</option>`).join('')}</select>
      <button class="btn sm" id="btnAdd">＋ 추가</button></div>
    <div class="seg" style="margin-top:8px">${btn('all', '전체')}${btn('sales', '매출')}${btn('store', '가게')}${btn('personal', '개인')}${btn('pending', '대기')}</div>
    ${rc ? `<a class="alert" href="#receipts" style="text-decoration:none;color:inherit;margin-top:10px">📷 영수증함: 분류 전 사진 ${rc}장</a>` : `<a class="muted small" href="#receipts" style="display:block;margin-top:10px">📷 영수증함 열기</a>`}
    <div class="seg" style="margin-top:10px"><button aria-pressed="${listMode === 'list'}" data-m="list">읽기 쉬운 내역</button><button aria-pressed="${listMode === 'journal'}" data-m="journal">복식 장부</button></div>
    ${listMode === 'list' ? `<div class="card list">${es.map(itemRow).join('') || '<div class="muted">이 달 기록이 없어요.</div>'}</div>`
      : `<div class="notice">간소화한 복식 장부예요. 세무 신고용이 아니에요. 신고는 세무사·홈택스 자료를 쓰세요.</div>
         <div class="card" style="overflow-x:auto"><table class="j"><tr><th>날짜</th><th>차변</th><th>대변</th><th class="right">금액</th></tr>
         ${es.filter(e => e.status === 'confirmed').map(e => { const j = L.journal(e); return `<tr><td>${md(e.date)}</td><td>${esc(j.debit)}</td><td>${esc(j.credit)}</td><td class="n">${won(j.amount)}</td></tr>`; }).join('')}</table></div>`}
  `);
  $('#month').onchange = e => { listMonth = e.target.value; listView(); };
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { listFilter = b.dataset.f; history.replaceState(null, '', '#list'); listView(); });
  document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { listMode = b.dataset.m; listView(); });
  $('#btnAdd').onclick = () => openEntry();
  bindRows();
}

// ───────── 입력/수정 시트 (사장님·에이전트 공용. 확인 단계 없이 바로 장부) ─────────
function openEntry(e, preset = {}) {
  if (e?.linked) return linkedView(e);
  if (BY === 'muse' && e && e.status !== 'receipt') return toast('에이전트는 기존 항목을 고치거나 지울 수 없어요. 사장님께 알려 주세요');
  const isNew = !e, wasReceipt = e?.status === 'receipt';
  e = e ? { ...e } : { id: uid(), date: TODAY(), kind: 'expense', scope: 'store', category: '', amount: 0, memo: '', pay: '', ...preset };
  let catTouched = !!e.category;
  const C = cats();
  const render = () => {
    const side = e.kind === 'sales' ? 'sales' : 'expense';
    const cs = S.settings.connections.filter(c => c.side === side);
    const catOpts = e.scope === 'personal' ? C.personal : [...C.variable, ...C.fixed];
    dialog(isNew ? (BY === 'muse' ? '에이전트 입력' : '직접 추가') : '내역 수정', `
      ${e.status === 'receipt' || e.receipt ? `<img class="receipt-img" id="rImg" alt="영수증 사진">` : ''}
      ${e.status === 'receipt' ? `<button class="btn sub" id="f-link" style="margin-top:8px">✅ 이미 장부에 있어요 — 「입력됨」으로 표시 (새로 넣지 않기)</button>` : ''}
      <label class="f">구분</label><div class="seg" id="f-kind"><button aria-pressed="${e.kind === 'sales'}" data-k="sales">매출</button><button aria-pressed="${e.kind === 'expense'}" data-k="expense">지출</button></div>
      <label class="f" for="f-date">날짜</label><input class="i" type="date" id="f-date" value="${e.date}" ${BY === 'muse' ? `min="${YESTERDAY()}" max="${TODAY()}"` : ''}>
      <label class="f" for="f-conn">연결 (어디서)</label><select class="i" id="f-conn"><option value="">선택 안 함</option>${cs.map(c => `<option value="${c.id}" ${c.id === e.conn ? 'selected' : ''}>${esc(c.name)} · ${L.CONN_TYPES[c.type].label}</option>`).join('')}</select>
      ${e.kind === 'sales' ? `<label class="f" for="f-stype">매출 구분</label><select class="i" id="f-stype">${Object.entries(L.SALES_TYPES).map(([k, v]) => `<option value="${k}" ${k === (e.salesType || 'hall') ? 'selected' : ''}>${v}</option>`).join('')}</select>`
      : `<label class="f">가게 / 개인</label><div class="seg" id="f-scope"><button aria-pressed="${e.scope !== 'personal'}" data-s="store">가게</button><button aria-pressed="${e.scope === 'personal'}" data-s="personal">개인</button></div>
         <label class="f" for="f-cat">카테고리</label><select class="i" id="f-cat"><option value="">선택</option>${catOpts.map(c => `<option ${c === e.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
         <label class="f" for="f-pay">결제</label><select class="i" id="f-pay"><option value="">-</option>${S.settings.pays.map(p => `<option ${p === e.pay ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>`}
      <label class="f" for="f-amount">금액 (원)</label><input class="i" id="f-amount" inputmode="numeric" value="${e.amount || ''}" placeholder="0">
      <label class="f" for="f-memo">메모 (품목은 맨 앞에)</label><input class="i" id="f-memo" value="${esc(e.memo)}" placeholder="예: 양파 10kg">
      <div class="muted small" id="f-hint"></div>
      <div class="btns"><button class="btn" id="f-save">${BY === 'muse' ? '넣기' : '저장'}</button>
      ${isNew ? '' : '<button class="btn danger sm" id="f-del">삭제</button>'}</div>`);
    if ($('#rImg')) DB.getImg(e.id).then(src => { if (src) $('#rImg').src = src; });
    if ($('#rImg')) $('#rImg').onclick = ev => ev.target.classList.toggle('zoom');
    $('#f-link') && ($('#f-link').onclick = () => linkReceipt(e));
    const sync = () => { e.date = $('#f-date').value; e.conn = $('#f-conn').value || null; e.amount = Number($('#f-amount').value.replace(/[^\d]/g, '')) || 0; e.memo = $('#f-memo').value.trim();
      if ($('#f-stype')) e.salesType = $('#f-stype').value; if ($('#f-cat')) e.category = $('#f-cat').value; if ($('#f-pay')) e.pay = $('#f-pay').value; };
    document.querySelectorAll('#f-kind button').forEach(b => b.onclick = () => { sync(); e.kind = b.dataset.k; e.conn = null; render(); });
    document.querySelectorAll('#f-scope button').forEach(b => b.onclick = () => { sync(); e.scope = b.dataset.s; if (e.scope === 'personal') e.category = '생활비'; else if (e.category === '생활비') e.category = ''; render(); });
    $('#f-cat') && ($('#f-cat').onchange = () => { catTouched = true; });
    $('#f-conn').onchange = () => { const c = conn($('#f-conn').value); if (c?.salesType && $('#f-stype')) $('#f-stype').value = c.salesType; if (c?.category && $('#f-cat') && !catTouched) $('#f-cat').value = c.category; };
    $('#f-memo').oninput = () => { const s = L.suggestCat($('#f-memo').value); if (!s || !$('#f-cat')) return $('#f-hint').textContent = '';
      if (!catTouched && e.scope !== 'personal') $('#f-cat').value = s; else if ($('#f-cat').value !== s) $('#f-hint').textContent = `메모를 보면 「${s}」 같아요.`; };
    $('#f-save').onclick = async () => {
      sync();
      if (!e.amount) return toast('금액을 넣어 주세요');
      if (BY === 'muse' && (e.date < YESTERDAY() || e.date > TODAY())) return toast('에이전트는 오늘·어제 거래만 넣을 수 있어요');
      if (e.kind === 'expense' && !e.category) return toast('카테고리를 골라 주세요');
      if (e.kind === 'sales') { e.category = L.SALES_TYPES[e.salesType || 'hall']; e.scope = 'store'; }
      e.status = 'confirmed'; // 확인 단계 없음 (영수증 포함)
      e.by = isNew ? BY : (BY === 'muse' ? 'muse' : e.by || 'owner');
      if (BY === 'muse' && (isNew || wasReceipt) && L.dupOf(S.entries, e)) { await logDup(e); return toast('같은 날·같은 출처·같은 금액이 이미 있어서 넣지 않았어요'); }
      await save(e); closeDialog(); toast(BY === 'muse' ? '장부에 넣었어요' : '저장했어요'); route();
    };
    $('#f-del') && ($('#f-del').onclick = async () => { if (await ask('이 내역을 지울까요? 지우면 되돌릴 수 없어요.')) { await remove(e.id); toast('지웠어요'); route(); } });
  };
  render();
}

// ───────── 📷 영수증: 사진 1장 → 영수증함(분류 전) → Muse가 채움 → 사장님 확인 1탭 ─────────
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); // 자르지 않고 비율 그대로 축소
  return c.toDataURL('image/jpeg', 0.7);
}
async function onReceipt(file) {
  if (!file) return;
  try {
    const id = uid(), data = await shrink(file);
    const rConn = S.settings.connections.find(c => c.type === 'receipt');
    await DB.putImg(id, data);
    await save({ id, date: TODAY(), kind: 'expense', scope: 'store', category: '', amount: 0, memo: '', status: 'receipt', receipt: true, conn: rConn?.id || null, by: 'owner' });
    toast(`영수증함에 넣었어요. ${AG().ga} 분류하면 바로 장부에 들어가요`);
    location.hash = '#receipts'; route();
  } catch (err) { toast('사진을 저장하지 못했어요: ' + err.message); }
}
function receipts() {
  const rs = S.entries.filter(e => e.receipt).sort((a, b) => (b.date + (b.at || 0)).localeCompare(a.date + (a.at || 0)));
  const row = e => {
    if (e.linked) { const ls = linkedOf(e); return `<div class="it"><div class="d">${md(e.date)}</div><div class="c"><b>입력됨</b><span class="tag ok">장부 연결 ${ls.length}건</span>
      <small>${esc(ls.map(x => `${x.scope === 'personal' ? '개인' : '가게'} ${x.category} ${won(x.amount)}`).join(' + ') || '연결된 기록이 지워졌어요')}</small></div>
      <div class="a">−${won(L.sum(ls))}</div><button class="ib" data-edit="${e.id}" aria-label="연결된 기록 보기">보기</button>${BY !== 'muse' ? `<button class="ib" data-xdel="${e.id}" aria-label="사진 삭제">🗑</button>` : ''}</div>`; }
    return `<div class="it"><div class="d">${md(e.date)}</div><div class="c"><b>${e.status === 'receipt' ? '분류 전 사진' : esc(e.category)}</b>
      <small>${e.status === 'receipt' ? '사진만 있어요' : `${esc(e.memo)} · ${e.scope === 'personal' ? '개인' : '가게'}${e.by === 'muse' || e.by === 'agent' ? ' · 에이전트 입력' : ''}`}</small></div>
      <div class="a">${e.amount ? '−' + won(e.amount) : ''}</div>${e.status === 'receipt' ? `<button class="ib" data-rlink="${e.id}" aria-label="이미 입력됨으로 표시">입력됨?</button>` : ''}${BY !== 'muse' || e.status === 'receipt' ? `<button class="ib" data-edit="${e.id}" aria-label="${e.status === 'receipt' ? '열기' : '수정'}">${e.status === 'receipt' ? '열기' : '✏️'}</button>` : ''}${BY !== 'muse' ? `<button class="ib" data-xdel="${e.id}" aria-label="삭제">🗑</button>` : ''}</div>`;
  };
  view(`<h2>영수증함</h2>
    <div class="card"><b>어떻게 되나요?</b><ol class="steps"><li>📷 버튼으로 영수증 사진 1장</li><li>${AG().ga} 사진을 보고 금액·카테고리·가게/개인을 분류해요 (앱 안의 AI가 아니에요)</li><li>${AG().ga} 채팅에서 영수증과 넣을 내용을 보여 준 뒤 장부에 바로 넣어요. 틀린 건 여기서 ✏️ 고치거나 🗑 지워요</li><li>이미 장부에 들어간 영수증이면 [입력됨?]으로 그 기록과 이어 「입력됨」으로 표시해요 (새로 넣지 않아요)</li></ol>
    <button class="btn sub sm" id="btnMuseR">🤖 에이전트에게 맡기기</button></div>
    <div class="card list" id="rList">${rs.map(row).join('') || '<div class="muted">아직 영수증이 없어요.</div>'}</div>`);
  $('#btnMuseR').onclick = () => handoff({ name: '오프라인 영수증', type: 'receipt' });
  document.querySelectorAll('[data-rlink]').forEach(b => b.onclick = () => linkReceipt(S.entries.find(e => e.id === b.dataset.rlink)));
  bindRows();
}
// 이미 장부에 있는 영수증: 사진(분류 전 자리)을 그 장부 기록들과 잇기만 한다. 새 기록을 만들지 않고, 사진 자리는 status 'receipt' 그대로(합계에 안 들어감) + linked
const linkedOf = r => (r.linked || []).map(id => S.entries.find(x => x.id === id)).filter(Boolean);
function linkReceipt(r) {
  const taken = new Set(S.entries.flatMap(x => x.id !== r.id ? x.linked || [] : []));
  const from = L.ymd(new Date(new Date(r.date + 'T00:00').getTime() - 7 * 864e5)), to = L.ymd(new Date(new Date(r.date + 'T00:00').getTime() + 864e5));
  const cand = S.entries.filter(x => x.kind === 'expense' && x.status !== 'receipt' && x.date >= from && x.date <= to && !taken.has(x.id))
    .sort((a, b) => Math.abs(new Date(a.date) - new Date(r.date)) - Math.abs(new Date(b.date) - new Date(r.date)) || b.amount - a.amount);
  const sel = new Set(r.linked || []);
  dialog('이미 입력됨으로 표시', `<img class="receipt-img" id="lkImg" alt="영수증 사진">
    <p class="small" style="margin:8px 0 4px">이 영수증이 이미 장부에 들어간 기록을 골라요. 새로 넣지 않고 영수증을 「입력됨」으로 바꿔요. (${md(from)}~${md(to)} 지출)</p>
    <div class="list" id="lkList">${cand.map(x => `<label class="it" style="gap:8px"><input type="checkbox" data-lk="${x.id}" ${sel.has(x.id) ? 'checked' : ''}><div class="d">${md(x.date)}</div><div class="c"><b>${esc(x.category)}</b>${x.scope === 'personal' ? '<span class="tag p">개인</span>' : ''}<small>${esc(x.memo || '')}</small></div><div class="a">−${won(x.amount)}</div></label>`).join('') || '<div class="muted">이 날짜 근처 지출 기록이 없어요.</div>'}</div>
    <div class="row" style="margin-top:8px"><div class="grow">고른 합계</div><b id="lkSum">${won(0)}</b></div>
    <div class="btns"><button class="btn" id="lkOk" disabled>「입력됨」으로 표시</button></div>`);
  DB.getImg(r.id).then(src => { if (src && $('#lkImg')) $('#lkImg').src = src; });
  const upd = () => { const ids = [...document.querySelectorAll('[data-lk]:checked')].map(c => c.dataset.lk); $('#lkSum').textContent = won(L.sum(ids.map(id => S.entries.find(x => x.id === id)))); $('#lkOk').disabled = !ids.length; return ids; };
  document.querySelectorAll('[data-lk]').forEach(c => c.onchange = upd); upd();
  $('#lkOk').onclick = async () => {
    const ids = upd(); if (!ids.length) return;
    await save({ ...r, linked: ids, linkedAt: Date.now(), linkedBy: BY }); // 사진 자리만 바꾼다. 장부 기록은 그대로
    closeDialog(); toast(`영수증을 「입력됨」으로 표시했어요 · 장부 ${ids.length}건 ${won(L.sum(ids.map(id => S.entries.find(x => x.id === id))))}`); route();
  };
}
function linkedView(r) {
  const ls = linkedOf(r);
  dialog('영수증 · 입력됨', `<img class="receipt-img" id="lkImg" alt="영수증 사진">
    <p class="small" style="margin:8px 0 4px">이 영수증은 아래 장부 기록으로 이미 들어가 있어요. 합계 ${won(L.sum(ls))}</p>
    <div class="list">${ls.map(x => itemRow(x)).join('') || '<div class="muted">연결된 기록이 지워졌어요.</div>'}</div>
    ${BY !== 'muse' ? '<div class="btns"><button class="btn line sm" id="lkUndo">「입력됨」 표시 풀기</button></div>' : ''}`);
  DB.getImg(r.id).then(src => { if (src && $('#lkImg')) $('#lkImg').src = src; });
  bindRows();
  $('#lkUndo') && ($('#lkUndo').onclick = async () => { const { linked, linkedAt, linkedBy, ...rest } = r; await save(rest); closeDialog(); toast('표시를 풀었어요 (장부 기록은 그대로)'); route(); });
}

// ───────── 연결 허브: 종류별, 어떤 업체든 추가·삭제. 프리셋은 예시일 뿐 ─────────
const GUIDES = {
  pos: a => ['사장님이 포스 관리자 사이트(또는 앱)를 열고 직접 로그인해요', '매출 리포트 → 오늘(일별) 매출 화면을 띄워요', `${a.ga} 화면의 합계를 읽어요 (홀·포장이 나뉘면 따로)`, `${a.ga} 입력함에 넣으면 바로 장부에 들어가요 (중복은 앱이 막아요)`, '틀린 게 있으면 사장님이 「기록」에서 고치거나 지워요'],
  delivery: a => ['사장님이 배달앱 사장님 사이트를 열고 직접 로그인해요', '주문내역 또는 정산 → 오늘 주문 합계 화면', `${a.ga} 주문 금액 합계를 읽어요 (수수료·광고비는 월 정산 때 지출로)`, `${a.ga} 입력함에 넣으면 바로 장부에 들어가요`, '틀린 게 있으면 「기록」에서 고쳐요'],
  shop: a => ['사장님이 쇼핑몰을 열고 직접 로그인해요', '주문/구매 내역 화면을 띄워요', `${a.ga} 품목·금액·날짜를 읽고 카테고리(식자재·포장·소모품·비품 등)를 정해요`, `${a.ga} 입력함에 넣으면 바로 장부에 들어가요`, '틀린 게 있으면 「기록」에서 고쳐요'],
  supply: a => ['거래처 주문내역·거래명세서 화면이나 종이 명세서 사진을 준비해요', `${a.ga} 품목·용량·수량·금액을 읽어요`, `${a.ga} 지출(기본 카테고리)로 넣으면 바로 장부에 들어가요`, '틀린 게 있으면 「기록」에서 고쳐요'],
  receipt: a => ['📷 버튼으로 영수증 사진을 찍어 영수증함에 넣어요', `${a.ga} 영수증함을 열어 금액·카테고리·가게/개인을 채워요`, `${a.ga} 채팅에서 영수증과 넣을 내용을 보여 주고 바로 넣어요`, '틀린 건 사장님이 영수증함에서 고치거나 지워요'],
};
function connState(c) {
  if (c.status === 'removing') return `<span class="tag wait">연결 끊는 중…</span><small>${AG().ga} 연결을 끊고 확인하면 목록에서 빠지고 [추가하기]로 돌아가요</small>`;
  if (c.status === 'connected') return `<span class="tag ok">연결됨</span><small>마지막 에이전트 활동 ${c.lastAgentAt ? fmtTime(c.lastAgentAt) : '-'}</small>`;
  return `<span class="tag wait">추가됨 (연결 중…)</span><small>${AG().ga} 연결을 확인하면 「연결됨」으로 바뀌어요</small>`;
}
// 연결 행 버튼: [AI에게 시키기] [삭제하기]. 끊는 중이면 [다시 시키기] [바로 지우기](에이전트 확인 없이 앱에서만)
function connButtons(c, cls) {
  if (c.status === 'removing') return `<button class="${cls}" data-rmgo="${c.id}">다시 시키기</button><button class="${cls}" data-rmnow="${c.id}">바로 지우기</button>`;
  return `<button class="${cls}" data-muse="${c.id}">AI에게 시키기</button><button class="${cls}" data-rm="${c.id}" aria-label="${esc(c.name)} 연결 삭제하기">삭제하기</button>`;
}
function bindConnButtons() {
  document.querySelectorAll('[data-muse]').forEach(b => b.onclick = () => { const c = conn(b.dataset.muse); c.status === 'connected' ? handoff(c) : addAndHandoff(c); });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => removeAndHandoff(conn(b.dataset.rm)));
  document.querySelectorAll('[data-rmgo]').forEach(b => b.onclick = async () => { const c = conn(b.dataset.rmgo); let ib = null; try { ib = await ensureInbox(); } catch { return handoff(c, false, removeText); } shareFlow(removeText(c, ib), c, removeText); });
  document.querySelectorAll('[data-rmnow]').forEach(b => b.onclick = async () => { const c = conn(b.dataset.rmnow); if (!(await ask(`「${c.name}」을 에이전트 확인 없이 앱에서만 지울까요? (이미 넣은 내역은 남아요)`))) return; await dropConn(c); toast('지웠어요'); refreshConnUI(); });
}
function hub() {
  const cs = S.settings.connections, names = new Set(cs.map(c => c.name)), a = AG();
  view(`<h2>연결 허브</h2>
    <div class="muted">[추가하기]를 누르면 앱이 바로 연결되는 게 아니라 <b>${a.eul}</b> 공유 목록으로 불러 연결을 시켜요. ${a.ga} 접속을 확인해 주면 「연결됨」과 마지막 활동 시간이 떠요. 비밀번호는 저장하지도 묻지도 않아요. 목록에 없으면 <b>＋ 연결 추가</b>.</div>
    ${Object.entries(L.CONN_TYPES).map(([t, T]) => `<h3>${T.icon} ${T.label}</h3><div class="card list">
      ${cs.filter(c => c.type === t).map(c => `<div class="it"><div class="c"><b>${esc(c.name)}</b> ${connState(c)}</div>
        ${connButtons(c, 'ib')}</div>`).join('')}
      ${L.PRESETS.filter(p => p.type === t && !names.has(p.name)).map(p => `<div class="it"><div class="c"><b>${esc(p.name)}</b><small>추천 예시</small></div>
        <button class="btn sm" data-preset="${esc(p.name)}">추가하기</button></div>`).join('')}
      ${cs.some(c => c.type === t) || L.PRESETS.some(p => p.type === t && !names.has(p.name)) ? '' : '<div class="muted small">아직 없음</div>'}
      </div>`).join('')}
    <button class="btn" style="margin-top:14px" id="btnAddConn">＋ 연결 추가 (다른 포스·배달앱·쇼핑몰·공급처)</button>
    <div class="muted small" style="margin-top:10px">에이전트 지침 전문: <a href="muse-agent.txt" target="_blank">muse-agent.txt</a></div>`);
  document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => { const p = L.PRESETS.find(x => x.name === b.dataset.preset); addAndHandoff({ id: uid(), ...p }); });
  bindConnButtons();
  $('#btnAddConn').onclick = addConn;
}
function addConn() {
  const n = { type: 'pos', side: 'sales', salesType: 'hall', category: '' };
  const render = () => {
    dialog('연결 추가', `
      <label class="f" for="c-name">업체 이름</label><input class="i" id="c-name" placeholder="예: OK포스, 배달특급, 11번가, ○○식자재" value="${esc(n.name || '')}">
      <label class="f" for="c-type">종류</label><select class="i" id="c-type">${Object.entries(L.CONN_TYPES).map(([k, T]) => `<option value="${k}" ${k === n.type ? 'selected' : ''}>${T.icon} ${T.label}</option>`).join('')}</select>
      ${n.type === 'shop' ? `<label class="f">이 쇼핑몰은</label><div class="seg" id="c-side"><button aria-pressed="${n.side === 'expense'}" data-v="expense">물건을 사는 곳 (지출)</button><button aria-pressed="${n.side === 'sales'}" data-v="sales">내가 파는 곳 (매출)</button></div>` : ''}
      ${n.side === 'sales' ? `<label class="f" for="c-st">매출 구분</label><select class="i" id="c-st">${Object.entries(L.SALES_TYPES).map(([k, v]) => `<option value="${k}" ${k === n.salesType ? 'selected' : ''}>${v}</option>`).join('')}</select>`
        : `<label class="f" for="c-cat">기본 카테고리 (선택)</label><select class="i" id="c-cat"><option value="">${AG().ga} 품목마다 정함</option>${cats().variable.map(c => `<option ${c === n.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`}
      <label class="f" for="c-url">사이트 주소 (선택)</label><input class="i" id="c-url" placeholder="https://" value="${esc(n.url || '')}">
      <button class="btn" style="margin-top:14px" id="c-save">추가</button>`);
    const sync = () => { n.name = $('#c-name').value.trim(); n.url = $('#c-url').value.trim(); if ($('#c-st')) n.salesType = $('#c-st').value; if ($('#c-cat')) n.category = $('#c-cat').value; };
    $('#c-type').onchange = () => { sync(); n.type = $('#c-type').value; const T = L.CONN_TYPES[n.type]; n.side = T.side; n.salesType = T.salesType || 'hall'; render(); };
    document.querySelectorAll('#c-side button').forEach(b => b.onclick = () => { sync(); n.side = b.dataset.v; n.salesType = 'shop'; render(); });
    $('#c-save').onclick = async () => {
      sync(); if (!n.name) return toast('업체 이름을 넣어 주세요');
      if (n.url && !/^https?:\/\//.test(n.url)) n.url = 'https://' + n.url;
      const c = { id: uid(), name: n.name, type: n.type, side: n.side, url: n.url || '' };
      if (n.side === 'sales') c.salesType = n.salesType; else if (n.category) c.category = n.category;
      closeDialog(); addAndHandoff(c);
    };
  };
  render();
}
// ───────── 분석 (광고 없음) ─────────
function analysis() {
  const today = TODAY(), ym = L.ymOf(today), prev = L.addMonths(ym, -1);
  const cur = L.monthTotals(S.entries, ym, today), pv = L.monthTotals(S.entries, prev, today);
  const c1 = L.byCategory(cur.list), c0 = L.byCategory(pv.list);
  const keys = [...new Set([...Object.keys(c1), ...Object.keys(c0)])].sort((a, b) => (c1[b] || 0) - (c1[a] || 0));
  const max = Math.max(1, ...keys.map(k => Math.max(c1[k] || 0, c0[k] || 0)));
  const st = L.salesByType(cur.list), stTotal = L.sum(Object.values(st).map(amount => ({ amount }))) || 1;
  const months = Array.from({ length: 6 }, (_, i) => L.addMonths(ym, i - 5));
  const nets = months.map(m => { const t = L.monthTotals(S.entries, m, today); return t.sales - t.expense; });
  const nmax = Math.max(1, ...nets.map(Math.abs));
  view(`<h2>카테고리별 지출 <span class="muted">${ym.slice(5)}월 vs ${prev.slice(5)}월</span></h2>
    <div class="card">${keys.map(k => `<div style="margin:8px 0"><div class="row"><div class="grow">${esc(k)}</div><b>${won(c1[k] || 0)}</b></div>
      <div class="bar" style="width:${(c1[k] || 0) / max * 100}%"></div><div class="bar prev" style="width:${(c0[k] || 0) / max * 100}%" title="지난달 ${won(c0[k] || 0)}"></div></div>`).join('')
      || '<div class="muted">이번 달 지출 기록이 없어요.</div>'}
      <div class="muted small">굵은 막대 = 이번 달 · 얇은 막대 = 지난달</div></div>
    <h2>매출 구분 비율 <span class="muted">이번 달</span></h2>
    <div class="card">${Object.entries(st).map(([k, v]) => `<div class="row"><div class="grow">${L.SALES_TYPES[k]}</div><span>${won(v)} · ${Math.round(v / stTotal * 100)}%</span></div>`).join('') || '<div class="muted">이번 달 매출 기록이 없어요.</div>'}</div>
    <h2>순이익 추이 <span class="muted">최근 6개월</span></h2>
    <div class="card">${months.map((m, i) => `<div class="row" style="margin:6px 0"><div style="width:42px" class="muted">${Number(m.slice(5))}월</div>
      <div class="grow"><div class="bar" style="width:${Math.abs(nets[i]) / nmax * 100}%;background:${nets[i] < 0 ? 'var(--apricot)' : 'var(--sage)'}"></div></div><span style="width:110px" class="right">${signed(nets[i])}</span></div>`).join('')}</div>`);
}

// ───────── 설정: 가게·연결·고정비·카테고리·결제·알림·백업·내보내기 한곳에 ─────────
function settings() {
  if (BY === 'muse') return view('<h2>설정</h2><div class="notice">에이전트 입력 모드에서는 설정을 바꿀 수 없어요. 연결·고정비·카테고리는 사장님이 바꿔요.</div>');
  const s = S.settings, C = cats();
  view(`<h2>설정</h2>
    <a class="alert" href="#help" style="text-decoration:none;color:inherit">🐱<span><b>처음 사용하세요?</b><br><span class="small">가게콕핏2 쓰는 법 · 달력 · 기록 · 영수증 · 에이전트에게 맡기기</span></span></a>
    <a class="alert" href="#agent" style="text-decoration:none;color:inherit;background:#e7eee3">🤖<span><b>AI 에이전트가 해야 할 일</b><br><span class="small">Muse·Pickle이 읽는 안내 · 원탭 복사</span></span></a>
    <div class="card"><label class="f" for="s-name">가게 이름</label><div class="row"><input class="i grow" id="s-name" value="${esc(s.storeName)}" placeholder="예: 크래프트버거"><button class="btn sm" id="s-name-save">저장</button></div></div>

    <h3>연결</h3><div class="card"><div class="row"><div class="grow">${s.connections.length}개 연결됨</div><a class="btn sm" href="#hub" style="text-decoration:none">연결 허브</a></div></div>

    <h3>고정비 (매달 자동 1건, 중복 없음)</h3>
    <div class="card list">${s.fixed.map(f => `<div class="it"><div class="d">${f.day}일</div><div class="c"><b>${esc(f.name)}</b><small>${esc(f.category)}</small></div><div class="a">${won(f.amount)}</div><button class="ib" data-fx="${f.id}">✏️</button></div>`).join('') || '<div class="muted small">등록된 고정비가 없어요</div>'}
      <button class="btn sub sm" style="margin-top:8px" id="s-fx-add">＋ 고정비 추가</button></div>

    <h3>카테고리</h3>
    <div class="card small"><div><b>가게 변동비</b> ${C.variable.map(esc).join(' · ')}</div><div style="margin-top:4px"><b>가게 고정비</b> ${C.fixed.map(esc).join(' · ')}</div><div style="margin-top:4px"><b>개인</b> ${C.personal.map(esc).join(' · ')}</div>
      ${s.customCats.length ? `<div style="margin-top:6px">내가 추가: ${s.customCats.map(c => `<button class="tag" data-rmcat="${esc(c.name)}">${esc(c.name)} ✕</button>`).join(' ')}</div>` : ''}
      <div class="row" style="margin-top:8px"><input class="i grow" id="s-cat" placeholder="새 카테고리"><select class="i" id="s-catg" style="width:110px"><option value="variable">변동비</option><option value="fixed">고정비</option><option value="personal">개인</option></select><button class="btn sm" id="s-cat-add">추가</button></div></div>

    <h3>결제수단</h3>
    <div class="card"><div class="chips">${s.pays.map(p => `<button class="chip" data-rmpay="${esc(p)}">${esc(p)} ✕</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><input class="i grow" id="s-pay" placeholder="예: 법인카드"><button class="btn sm" id="s-pay-add">추가</button></div></div>

    <h3>백업 · 내보내기</h3>
    <div class="card"><div class="btns"><button class="btn sub sm" id="s-csv">엑셀용 CSV 내보내기</button><button class="btn sub sm" id="s-json">백업 파일 받기</button></div>
      <label class="f" for="s-import">백업 파일 가져오기 (같은 건은 덮어씀)</label><input type="file" id="s-import" accept="application/json"></div>

    <h3>에이전트</h3>
    <div class="card small">가게콕핏2 앱 안에는 AI가 없어요. 수집·입력·분류는 Muse(또는 Pickle) 에이전트가 앱 밖에서 하고, 사장님은 틀린 것만 고쳐요.
      <label class="f">쓰는 에이전트</label><div class="seg" id="s-ag">${Object.entries(AGENTS).map(([k, a]) => `<button aria-pressed="${k === s.agent}" data-sag="${k}">${a.name}</button>`).join('')}</div>
      <div class="muted" style="margin-top:6px">에이전트가 넣은 항목은 확인 단계 없이 바로 장부에 들어가요. 같은 날·같은 출처·같은 금액은 중복으로 건너뛰어요. 틀린 건 「기록」에서 고치거나 지워요.</div>
      <label class="row" style="margin-top:10px;gap:8px"><input type="checkbox" id="s-ask" ${s.skipConnectAsk ? '' : 'checked'}><span class="grow">가게콕핏 입장할 때 연결 안내 보기</span></label>
      <label class="row" style="margin-top:6px;gap:8px"><input type="checkbox" id="s-tip" ${s.hideShareTip ? '' : 'checked'}><span class="grow">AI에게 시키기 전에 안내 팝업 보기</span></label>
      <div style="margin-top:10px">입력함: ${s.inbox && s.inbox.expiresAt > Date.now() ? `<code>${esc(ORIGIN)}?inbox=${esc(s.inbox.code)}</code> · ${fmtTime(s.inbox.expiresAt)}까지 <button class="btn line sm" id="s-ib-close">입력함 닫기</button>` : '없음 (맡기기를 누르면 24시간짜리가 생겨요)'}</div>
      <div style="margin-top:6px"><a href="#agent">🤖 AI 에이전트가 해야 할 일</a> · 사장님 브라우저를 같이 쓰는 에이전트용 입력 주소: <code>${esc(ORIGIN)}?by=muse</code></div></div>

    <div class="notice">가게콕핏2의 간소화 장부·복식 장부는 가게 운영 참고용이에요. 세무 신고용이 아니에요.</div>
    <div class="card small"><div class="row"><div class="grow">버전</div><b>v${L.VERSION}</b></div><div class="row"><div class="grow">저장</div><span>${DB.modeLabel()}</span></div><div class="row"><div class="grow">저장된 기록</div><span id="s-count">${S.entries.length.toLocaleString('ko-KR')}건</span></div>
      <button class="btn line" style="margin-top:10px" id="s-out">${DB.hasFirebase ? '로그아웃' : '처음 화면으로'}</button></div>`);
  const ss = async (msg) => { await saveSettings(); toast(msg || '저장했어요'); settings(); };
  $('#s-name-save').onclick = () => { s.storeName = $('#s-name').value.trim(); ss(); $('#storeName').textContent = s.storeName || '스마트 가계부'; };
  $('#s-fx-add').onclick = () => editFixed();
  document.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => editFixed(s.fixed.find(f => f.id === b.dataset.fx)));
  $('#s-cat-add').onclick = () => { const name = $('#s-cat').value.trim(); if (!name) return; s.customCats.push({ name, group: $('#s-catg').value }); ss(); };
  document.querySelectorAll('[data-rmcat]').forEach(b => b.onclick = () => { s.customCats = s.customCats.filter(c => c.name !== b.dataset.rmcat); ss('지웠어요 (이미 쓴 내역은 그대로)'); });
  $('#s-pay-add').onclick = () => { const p = $('#s-pay').value.trim(); if (p && !s.pays.includes(p)) { s.pays.push(p); ss(); } };
  document.querySelectorAll('[data-rmpay]').forEach(b => b.onclick = () => { s.pays = s.pays.filter(p => p !== b.dataset.rmpay); ss(); });
  $('#s-csv').onclick = () => download(`가게콕핏2_${TODAY()}.csv`, L.toCSV(S.entries.filter(e => e.status !== 'receipt'), connName), 'text/csv');
  $('#s-json').onclick = () => download(`가게콕핏2_백업_${TODAY()}.json`, JSON.stringify({ app: 'gagecockpit2', version: L.VERSION, settings: S.settings, entries: S.entries }, null, 1), 'application/json');
  $('#s-import').onchange = async ev => {
    try {
      const d = JSON.parse(await ev.target.files[0].text());
      if (d.app !== 'gagecockpit2' || !Array.isArray(d.entries)) throw new Error('가게콕핏2 백업 파일이 아니에요');
      if (!(await ask(`내역 ${d.entries.length}건과 설정을 가져올까요?`, '가져오기'))) return;
      for (const e of d.entries) if (e && e.id && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) await save(e);
      S.settings = Object.assign(DEFAULT_SETTINGS(), d.settings); await saveSettings(); toast('가져왔어요'); route();
    } catch (err) { toast('가져오기 실패: ' + err.message); }
  };
  document.querySelectorAll('[data-sag]').forEach(b => b.onclick = () => { s.agent = b.dataset.sag; ss(); });
  $('#s-ask').onchange = e => { s.skipConnectAsk = !e.target.checked; ss(); };
  $('#s-tip').onchange = e => { s.hideShareTip = !e.target.checked; ss(); };
  $('#s-ib-close') && ($('#s-ib-close').onclick = async () => { try { await DB.closeInbox(s.inbox.code); } catch (e) { console.warn(e); } s.inbox = null; ss('입력함을 닫았어요. 그 주소로는 더 못 넣어요'); });
  $('#s-out').onclick = async () => { await DB.signOutAll(); location.hash = ''; location.reload(); };
}
function editFixed(f) {
  const isNew = !f; f = f ? { ...f } : { id: uid(), name: '', category: '임대·관리비', amount: 0, day: 1 };
  dialog(isNew ? '고정비 추가' : '고정비 수정', `
    <label class="f" for="x-name">이름</label><input class="i" id="x-name" value="${esc(f.name)}" placeholder="예: 가게 임대료">
    <label class="f" for="x-cat">카테고리</label><select class="i" id="x-cat">${[...cats().fixed, ...cats().variable].map(c => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="f" for="x-amt">금액 (원)</label><input class="i" id="x-amt" inputmode="numeric" value="${f.amount || ''}">
    <label class="f" for="x-day">매달 나가는 날</label><input class="i" id="x-day" type="number" min="1" max="31" value="${f.day}">
    <div class="btns"><button class="btn" id="x-save">저장</button>${isNew ? '' : '<button class="btn danger sm" id="x-del">삭제</button>'}</div>`);
  const ym = L.ymOf(TODAY()), today = TODAY();
  $('#x-save').onclick = async () => {
    f.name = $('#x-name').value.trim(); f.category = $('#x-cat').value; f.amount = Number($('#x-amt').value.replace(/[^\d]/g, '')) || 0; f.day = Math.min(31, Math.max(1, Number($('#x-day').value) || 1));
    if (!f.name || !f.amount) return toast('이름과 금액을 넣어 주세요');
    S.settings.fixed = S.settings.fixed.filter(x => x.id !== f.id).concat(f); await saveSettings();
    // 이번 달 아직 안 나간 건만 새 값으로(이미 나간 건은 실제 기록이라 그대로)
    const cur = S.entries.find(e => e.id === L.fixedId(f.id, ym));
    if (cur && cur.date > today) await remove(cur.id);
    await ensureFixed(); closeDialog(); toast('저장했어요'); settings();
  };
  $('#x-del') && ($('#x-del').onclick = async () => {
    if (!(await ask('이 고정비를 지울까요? (이미 나간 기록은 남아요)'))) return;
    S.settings.fixed = S.settings.fixed.filter(x => x.id !== f.id); await saveSettings();
    const cur = S.entries.find(e => e.id === L.fixedId(f.id, ym)); if (cur && cur.date > today) await remove(cur.id);
    closeDialog(); settings();
  });
}

// ───────── 📥 에이전트 입력함: 사장님 쪽 ─────────
// 입력함을 읽고: 출처(conn)가 붙은 항목이 오면 그 연결을 '연결됨' + 마지막 활동 시간으로. 연결 확인(ping)은 표시만 하고 지운다.
async function refreshInbox() {
  if (BY === 'muse') return false;
  let items; try { items = await DB.myInboxItems(); } catch (e) { console.warn('inbox', e); return false; }
  let changed = false;
  for (const it of items) {
    const c = conn(it.conn), at = tsMs(it.createdAt) || Date.now();
    if (c?.status === 'removing') { // 끊기 요청 뒤(시계 차이 2분 여유)에 온 연결 확인 = 끊었다는 확인 → 목록에서 뺀다
      if (it.kind === 'ping' && at >= (c.removeAt || 0) - 120000) { await dropConn(c); toast(`「${c.name}」 연결을 끊었어요`); changed = true; }
      continue;
    }
    if (c && (c.status !== 'connected' || at > (c.lastAgentAt || 0))) { c.status = 'connected'; c.lastAgentAt = Math.max(c.lastAgentAt || 0, at); changed = true; }
  }
  if (changed) await saveSettings();
  for (const it of items.filter(x => x.kind === 'ping')) await DB.delInboxItem(it.inbox, it.id).catch(e => console.warn(e));
  let added = 0, dup = 0;
  for (const it of items.filter(x => x.kind !== 'ping')) { const r = await ingestInbox(it); if (r === 'added') added++; if (r === 'dup') dup++; }
  S.inbox = [];
  if (added || dup) toast(`에이전트 항목 ${added}건을 장부에 넣었어요${dup ? ` · 중복 ${dup}건은 건너뛰었어요` : ''}`);
  return changed || added + dup > 0;
}
function inboxEntry(it) {
  const sales = it.kind === 'sales', c = conn(it.conn);
  return { id: 'ib_' + it.id, date: it.date, kind: it.kind, scope: sales ? 'store' : it.scope, amount: it.amount,
    category: sales ? L.SALES_TYPES[it.salesType || c?.salesType || 'hall'] : (it.category || '기타'), ...(sales ? { salesType: it.salesType || c?.salesType || 'hall' } : {}),
    conn: c ? c.id : null, memo: [it.memo, !c && it.source ? `출처 ${it.source}` : ''].filter(Boolean).join(' · '), pay: '', by: 'agent', status: 'confirmed', at: tsMs(it.createdAt) || Date.now() };
}
// 에이전트 항목은 확인 단계 없이 바로 장부로. 같은 날·같은 출처(없으면 카테고리)·같은 금액이 이미 있으면 넣지 않고 로그만 남긴다.
async function ingestInbox(it) {
  const e = inboxEntry(it);
  const r = S.entries.some(x => x.id === e.id) ? 'seen' : L.dupOf(S.entries, e) ? 'dup' : 'added';
  if (r === 'added') await save(e); else if (r === 'dup') await logDup(e, it.source);
  await DB.delInboxItem(it.inbox, it.id); // 장부에 옮긴(또는 건너뛴) 건 입력함에서 지운다 → 사장님이 지운 기록이 다시 들어오지 않게
  return r;
}
async function logDup(e, source) {
  const l = { at: Date.now(), date: e.date, kind: e.kind, amount: e.amount, conn: e.conn || null,
    label: `${source || connName(e.conn) || ''} ${e.kind === 'sales' ? (e.category || '') + ' 매출' : e.category || ''}`.trim() };
  console.info('[가게콕핏2] 중복이라 건너뜀', l);
  S.settings.agentLog = [l, ...(S.settings.agentLog || [])].slice(0, 100);
  await saveSettings();
}

// ───────── 📥 에이전트 입력함: 에이전트 쪽 (?inbox=코드, 로그인 없음, 넣기만) ─────────
async function inboxPage() {
  document.body.classList.add('muse');
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  ['#fab', 'nav.tabs'].forEach(x => $(x).classList.add('hidden'));
  $('#hdrDate').textContent = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  $('#hdrMode').textContent = '에이전트 입력함'; $('#storeName').textContent = '넣기만 할 수 있어요';
  $('#museBanner').textContent = '에이전트 입력함 · 여기 넣은 건 확인 단계 없이 사장님 장부에 바로 들어가요 · 중복 금지'; $('#museBanner').classList.remove('hidden');
  let box = null;
  try { box = await DB.agentInbox(INBOX); } catch (e) { console.warn('inbox', e); }
  if (!box || box.meta.closed || box.meta.expiresAt < Date.now())
    return view(`<h2>입력함이 닫혔어요</h2><div class="notice">이 입력함 주소는 기한이 지났거나 사장님이 닫았어요. 사장님께 앱에서 [🤖 에이전트에게 맡기기]를 다시 눌러 새 주소를 달라고 해 주세요.</div>`);
  const conns = box.meta.conns || [], C = L.allCats([]);
  const f = { kind: 'sales', date: TODAY(), scope: 'store', conn: '', salesType: 'hall', category: '', amount: '', memo: '' };
  const render = () => {
    const side = conns.filter(c => c.side === f.kind);
    const items = [...box.items].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    view(`<h2>📥 에이전트 입력함</h2>
      <div class="notice">이 화면은 넣기만 돼요. 장부 보기·수정·삭제·설정은 안 돼요. 오늘·어제 거래만, 지어내지 말고, 넣기 전에 아래 목록에서 중복을 확인하세요. ${fmtTime(box.meta.expiresAt)}까지 열려 있어요. 지침: <a href="${ORIGIN}#agent">AI 에이전트가 해야 할 일</a></div>
      <div class="card">
        <label class="f">구분</label><div class="seg" id="ib-kind"><button aria-pressed="${f.kind === 'sales'}" data-k="sales">매출</button><button aria-pressed="${f.kind === 'expense'}" data-k="expense">지출</button></div>
        <label class="f" for="ib-date">날짜</label><select class="i" id="ib-date">${[TODAY(), YESTERDAY()].map((d, i) => `<option value="${d}" ${d === f.date ? 'selected' : ''}>${d} (${i ? '어제' : '오늘'})</option>`).join('')}</select>
        <label class="f" for="ib-source">출처 (어디서 읽었나)</label><select class="i" id="ib-source"><option value="">기타 (메모에 적기)</option>${side.map(c => `<option value="${esc(c.id)}" ${c.id === f.conn ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        ${f.kind === 'sales' ? `<label class="f" for="ib-stype">매출 구분</label><select class="i" id="ib-stype">${Object.entries(L.SALES_TYPES).map(([k, v]) => `<option value="${k}" ${k === f.salesType ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          : `<label class="f">가게 / 개인</label><div class="seg" id="ib-scope"><button aria-pressed="${f.scope === 'store'}" data-s="store">가게</button><button aria-pressed="${f.scope === 'personal'}" data-s="personal">개인</button></div>
             <label class="f" for="ib-cat">카테고리</label><select class="i" id="ib-cat"><option value="">선택</option>${(f.scope === 'personal' ? C.personal : [...C.variable, ...C.fixed]).map(c => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`}
        <label class="f" for="ib-amount">금액 (원)</label><input class="i" id="ib-amount" inputmode="numeric" value="${esc(f.amount)}" placeholder="0">
        <label class="f" for="ib-memo">메모 (품목·출처, 200자까지)</label><input class="i" id="ib-memo" maxlength="200" value="${esc(f.memo)}" placeholder="예: 양파 10kg / 토스포스 일별 리포트">
        <button class="btn" style="margin-top:12px" id="ib-put">입력함에 넣기</button>
        <button class="btn line" style="margin-top:8px" id="ib-ping">🔗 연결 확인 (숫자 없이 「접속됐어요」만 알리기)</button>
        <div class="muted small">출처를 고르고 누르면 사장님 앱의 그 연결이 「연결됨」으로 바뀌어요. 실제로 그 화면에 접속했을 때만 누르세요.</div></div>
      <h3>이 화면에서 넣은 것 (${items.length}건 · 사장님 앱이 열리면 바로 장부로 옮겨져요)</h3>
      <div class="card list">${items.map(it => `<div class="it"><div class="d">${md(it.date)}</div><div class="c"><b>${esc(it.kind === 'ping' ? '🔗 연결 확인' : it.kind === 'sales' ? (L.SALES_TYPES[it.salesType] || '') + ' 매출' : it.category)}</b><small>${esc([it.source, it.memo].filter(Boolean).join(' · '))}</small></div><div class="a">${it.kind === 'ping' ? '' : won(it.amount)}</div></div>`).join('') || '<div class="muted small">아직 없어요.</div>'}</div>`);
    const sync = () => { f.date = $('#ib-date').value; f.conn = $('#ib-source').value; f.amount = $('#ib-amount').value; f.memo = $('#ib-memo').value;
      if ($('#ib-stype')) f.salesType = $('#ib-stype').value; if ($('#ib-cat')) f.category = $('#ib-cat').value; };
    document.querySelectorAll('#ib-kind button').forEach(b => b.onclick = () => { sync(); f.kind = b.dataset.k; f.conn = ''; render(); });
    document.querySelectorAll('#ib-scope button').forEach(b => b.onclick = () => { sync(); f.scope = b.dataset.s; f.category = f.scope === 'personal' ? '생활비' : ''; render(); });
    $('#ib-source').onchange = () => { const c = conns.find(x => x.id === $('#ib-source').value); if (c?.salesType && $('#ib-stype')) $('#ib-stype').value = c.salesType; if (c?.category && $('#ib-cat') && !$('#ib-cat').value) $('#ib-cat').value = c.category; };
    $('#ib-ping').onclick = async () => {
      sync(); const c = conns.find(x => x.id === f.conn);
      if (!c) return toast('어느 곳에 접속했는지 출처를 골라 주세요');
      const item = { id: uid(), date: TODAY(), kind: 'ping', scope: 'store', category: '', salesType: '', amount: 0, conn: c.id, source: c.name, memo: '연결 확인' };
      try { await DB.agentPut(INBOX, item); } catch (e) { return toast('알리지 못했어요: ' + (e.code || e.message)); }
      box.items.push(item); toast(`「${c.name}」 연결을 알렸어요`); render();
    };
    $('#ib-put').onclick = async () => {
      sync();
      const amount = Number(String(f.amount).replace(/[^\d]/g, '')) || 0, c = conns.find(x => x.id === f.conn);
      if (!amount) return toast('금액을 넣어 주세요');
      if (![TODAY(), YESTERDAY()].includes(f.date)) return toast('오늘·어제 거래만 넣을 수 있어요');
      if (f.kind === 'expense' && !f.category) return toast('카테고리를 골라 주세요');
      const item = { id: uid(), date: f.date, kind: f.kind, scope: f.kind === 'sales' ? 'store' : f.scope, category: f.kind === 'sales' ? L.SALES_TYPES[f.salesType] : f.category,
        salesType: f.kind === 'sales' ? f.salesType : '', amount, conn: c ? c.id : '', source: c ? c.name : '', memo: f.memo.trim().slice(0, 200) };
      const dup = box.items.find(x => x.kind !== 'ping' && x.date === item.date && x.kind === item.kind && x.amount === item.amount && (x.conn || '') === item.conn);
      if (dup) return toast(`같은 날·같은 출처·같은 금액(${won(amount)})을 이미 넣었어요. 중복은 넣지 않아요`);
      try { await DB.agentPut(INBOX, item); } catch (e) { return toast('넣지 못했어요: ' + (e.code || e.message)); }
      box.items.push(item); f.amount = ''; f.memo = ''; toast('넣었어요 · 사장님 장부로 바로 들어가요'); render();
    };
  };
  render();
}

// ───────── 진입 화면: 연결 상태 + [가게콕핏 입장] ─────────
function gate() {
  const cs = S.settings.connections, ok = cs.filter(c => c.status === 'connected').length;
  view(`<div class="gate-wrap"><img src="icons/icon-192.png" alt="콕냥" class="gate-logo">
    <h2>${esc(S.settings.storeName || '우리 가게')} 연결 상태</h2>
    <div class="gate-sum"><span class="tag ok">연결됨 ${ok}</span><span class="tag wait">연결 중 ${cs.length - ok}</span>${S.inbox.length ? `<span class="tag">입력함 ${S.inbox.length}건</span>` : ''}</div>
    <div class="card list">${cs.map(c => `<div class="it"><div class="c"><b>${esc(c.name)}</b> <span class="muted small">${L.CONN_TYPES[c.type]?.label || ''}</span> ${connState(c)}</div></div>`).join('')
      || '<div class="muted">아직 연결이 없어요. 입장하면 쓰는 포스·배달앱을 AI에게 연결시킬 수 있어요.</div>'}</div>
    <button class="btn gate-go" id="gateGo">가게콕핏 입장</button>
    <a class="muted small" href="#hub" style="display:block;text-align:center;margin-top:10px">연결 허브에서 관리하기</a></div>`);
  $('#gateGo').onclick = () => S.settings.skipConnectAsk ? enterCalendar() : connectAsk();
}
function enterCalendar() { $('#fullpop')?.remove(); pagerIdx = 0; calYm = null; location.hash = '#cockpit'; }
let askSkip = false;
function connectAsk() {
  const a = AG(), cs = S.settings.connections, names = new Set(cs.map(c => c.name));
  let el = $('#fullpop'); if (!el) { el = document.createElement('div'); el.id = 'fullpop'; el.className = 'fullpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'fp-h'); document.body.appendChild(el); }
  el.innerHTML = `<div class="fp-in"><img src="icons/icon-192.png" alt="" class="gate-logo"><h2 id="fp-h" tabindex="-1">사용하는 사이트들을 AI에 연결 하셨나요?</h2>
    <p class="muted">[AI에게 시키기]·[추가하기]를 누르면 ${a.ko}앱에게 연결을 맡겨요. 로그인은 사장님이 직접 하고, 비밀번호는 누구에게도 적지 않아요.</p>
    <div class="card list">${cs.map(c => `<div class="it"><div class="c"><b>${esc(c.name)}</b> ${connState(c)}</div><div class="fp-btns">${connButtons(c, 'btn sm')}</div></div>`).join('')}
      ${L.PRESETS.filter(p => p.type !== 'receipt' && !names.has(p.name)).map(p => `<div class="it"><div class="c"><b>${esc(p.name)}</b><small>${L.CONN_TYPES[p.type].label} · 추천 예시</small></div><button class="btn sm" data-fp-add="${esc(p.name)}">추가하기</button></div>`).join('')}</div>
    <label class="row fp-skip"><input type="checkbox" id="fp-skip" ${askSkip ? 'checked' : ''}><span>다시 보지 않기 (다음부터 입장하면 달력이 바로 열려요)</span></label>
    <button class="btn gate-go" id="fp-enter">달력 열기 →</button></div>`;
  $('#fp-skip').onchange = e => { askSkip = e.target.checked; };
  bindConnButtons();
  document.querySelectorAll('[data-fp-add]').forEach(b => b.onclick = () => addAndHandoff({ id: uid(), ...L.PRESETS.find(x => x.name === b.dataset.fpAdd) }));
  $('#fp-enter').onclick = async () => { if (askSkip) { S.settings.skipConnectAsk = true; await saveSettings(); } enterCalendar(); };
  el.scrollTop = 0; $('#fp-h').focus();
}
function refreshConnUI() { if ($('#fullpop')) connectAsk(); else if (['#hub', '#gate'].some(h => location.hash.startsWith(h))) route(); }

// ───────── 🔎 검색: 주소(#search?q=…&kind=…&cat=…&scope=…&from=…&to=…)에 조건이 남아 에이전트도 같은 검색을 열 수 있다 ─────────
function searchView() {
  const p = new URLSearchParams(location.hash.split('?')[1] || ''), f = Object.fromEntries(['q', 'kind', 'cat', 'scope', 'from', 'to'].map(k => [k, p.get(k) || '']));
  const res = L.searchEntries(S.entries, f), C = cats(), today = TODAY();
  const sales = res.filter(e => e.kind === 'sales'), exp = res.filter(e => e.kind === 'expense'), items = L.byItem(exp).slice(0, 8);
  const set = patch => { const n = new URLSearchParams(Object.entries({ ...f, ...patch }).filter(([, v]) => v)); history.replaceState(null, '', '#search' + (n.toString() ? '?' + n : '')); searchView(); };
  const range = { '이번 달': [L.ymOf(today) + '-01', today], '지난달': [L.addMonths(L.ymOf(today), -1) + '-01', L.addMonths(L.ymOf(today), -1) + '-' + String(L.daysIn(L.addMonths(L.ymOf(today), -1))).padStart(2, '0')], '최근 7일': [L.ymd(new Date(Date.now() - 6 * 864e5)), today], '전체 기간': ['', ''] };
  view(`<h2>🔎 ${f.kind === 'expense' ? '매입한 물건 검색' : f.kind === 'sales' ? '매출 검색' : '검색'}</h2>
    <div class="card">
      <div class="row"><input class="i grow" id="sq" type="search" placeholder="품목·메모·카테고리 (예: 양파, 쿠팡)" value="${esc(f.q)}" style="min-width:0"><button class="btn sm" id="sgo">검색</button></div>
      <div class="seg" style="margin-top:8px">${[['', '전체'], ['sales', '매출'], ['expense', '매입·지출']].map(([k, t]) => `<button aria-pressed="${f.kind === k}" data-sk="${k}">${t}</button>`).join('')}</div>
      <div class="row" style="margin-top:8px"><select class="i grow" id="scat" aria-label="카테고리"><option value="">카테고리 전체</option>${[...C.variable, ...C.fixed, ...C.personal, ...Object.values(L.SALES_TYPES)].map(c => `<option ${c === f.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select class="i" id="ssc" style="width:auto" aria-label="가게/개인"><option value="">가게+개인</option><option value="store" ${f.scope === 'store' ? 'selected' : ''}>가게</option><option value="personal" ${f.scope === 'personal' ? 'selected' : ''}>개인</option></select></div>
      <div class="row" style="margin-top:8px"><input class="i grow" type="date" id="sfrom" value="${f.from}" aria-label="시작 날짜" style="min-width:0"><span>~</span><input class="i grow" type="date" id="sto" value="${f.to}" aria-label="끝 날짜" style="min-width:0"></div>
      <div class="chips" style="margin-top:8px">${Object.keys(range).map(k => `<button class="chip" data-rg="${k}">${k}</button>`).join('')}</div></div>
    <div class="card"><div class="row"><div class="grow"><b>${res.length.toLocaleString('ko-KR')}건</b></div>${sales.length ? `<span class="plus">매출 ${won(L.sum(sales))}</span>` : ''}${exp.length ? `<span class="minus" style="margin-left:8px">지출 ${won(L.sum(exp))}</span>` : ''}</div>
      ${items.length ? `<div class="muted small" style="margin-top:8px">품목별 많이 쓴 순</div>${items.map(([w, v]) => `<div class="row"><button class="ib" data-item="${esc(w)}">${esc(w)}</button><div class="grow"></div><span>${won(v)}</span></div>`).join('')}` : ''}</div>
    <div class="card list">${res.slice(0, 200).map(itemRow).join('') || '<div class="muted">찾는 기록이 없어요.</div>'}</div>
    ${res.length > 200 ? '<div class="muted small">처음 200건만 보여요. 조건을 좁혀 보세요.</div>' : ''}
    <div class="muted small" style="margin-top:8px">이 검색 주소를 그대로 열면 같은 결과가 나와요(에이전트용): <code>${esc(ORIGIN + "?by=muse" + location.hash)}</code></div>`);
  $('#sgo').onclick = () => set({ q: $('#sq').value.trim() });
  $('#sq').onkeydown = e => { if (e.key === 'Enter') set({ q: $('#sq').value.trim() }); };
  document.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => set({ kind: b.dataset.sk }));
  $('#scat').onchange = e => set({ cat: e.target.value }); $('#ssc').onchange = e => set({ scope: e.target.value });
  $('#sfrom').onchange = e => set({ from: e.target.value }); $('#sto').onchange = e => set({ to: e.target.value });
  document.querySelectorAll('[data-rg]').forEach(b => b.onclick = () => set({ from: range[b.dataset.rg][0], to: range[b.dataset.rg][1] }));
  document.querySelectorAll('[data-item]').forEach(b => b.onclick = () => set({ q: b.dataset.item }));
  bindRows();
}

// ───────── 💬 사장님 게시판 (가게콕핏2 사용자끼리) ─────────
async function boardView() {
  view('<h2>💬 사장님 게시판</h2><div class="muted">불러오는 중…</div>');
  let posts = [];
  try { posts = await DB.listPosts(); } catch (e) { return view(`<h2>💬 사장님 게시판</h2><div class="notice">게시판을 열지 못했어요 (${esc(e.code || e.message)}). Firestore 규칙에 게시판이 아직 없으면 사장님이 규칙을 한 번 게시해야 해요.</div>`); }
  if (!location.hash.startsWith('#board')) return;
  view(`<h2>💬 사장님 게시판</h2>
    ${DB.boardShared() ? '<div class="muted small">가게콕핏2를 쓰는 사장님들끼리 보는 게시판이에요. 손님·직원 이름, 연락처, 사진 속 얼굴처럼 다른 사람 정보는 올리지 마세요.</div>' : '<div class="notice">체험 모드에서는 글이 이 기기에만 남아요. 구글 로그인하면 다른 사장님들과 같이 봐요.</div>'}
    <div class="card"><label class="f" for="bd-title">새 글</label><input class="i" id="bd-title" maxlength="80" placeholder="제목">
      <textarea class="i" id="bd-body" rows="4" maxlength="2000" placeholder="오늘 장사 이야기, 궁금한 점, 써 보니 좋았던 것" style="margin-top:6px"></textarea>
      <div class="row" style="margin-top:6px"><input class="i grow" id="bd-name" maxlength="20" value="${esc(S.settings.boardName || '익명 사장님')}" aria-label="이름" style="min-width:0"><button class="btn sm" id="bd-post">올리기</button></div></div>
    <div class="card list">${posts.map(p => `<div class="it post"><div class="c"><b>${esc(p.title)}</b><small>${esc(p.author)} · ${fmtTime(p.createdAt)}</small><div class="post-body">${esc(p.body)}</div></div>
      ${p.mine ? `<button class="ib" data-delpost="${esc(p.id)}" aria-label="내 글 지우기">🗑</button>` : ''}</div>`).join('') || '<div class="muted">아직 글이 없어요. 첫 글을 올려 보세요.</div>'}</div>`);
  $('#bd-post').onclick = async () => {
    const title = $('#bd-title').value.trim(), body = $('#bd-body').value.trim(), author = $('#bd-name').value.trim() || '익명 사장님';
    if (!title) return toast('제목을 넣어 주세요');
    try { await DB.addPost({ id: uid(), author, title, body }); } catch (e) { return toast('올리지 못했어요: ' + (e.code || e.message)); }
    if (author !== S.settings.boardName) { S.settings.boardName = author; saveSettings(); }
    toast('올렸어요'); boardView();
  };
  document.querySelectorAll('[data-delpost]').forEach(b => b.onclick = async () => { if (!(await ask('내 글을 지울까요?'))) return; await DB.delPost(b.dataset.delpost); toast('지웠어요'); boardView(); });
}

// ───────── 🏪 3D 가게 입장 ─────────
let stop3d = null;
async function store3dView() {
  const today = TODAY(), ym = L.ymOf(today), t = L.monthTotals(S.entries, ym, today), d = L.dayTotals(S.entries, today, today), profit = t.sales - t.expense;
  view(`<h2>🏪 3D 가게</h2><div class="s3d" id="s3d"><div class="muted" style="padding:20px">3D 가게를 불러오는 중…</div></div>
    <div class="muted small" style="margin-top:6px">한 손가락으로 끌면 둘러보고, 두 손가락으로 벌리면 가까이 가요. 간판에 이번 달 숫자가 떠요.</div>`);
  try {
    const { open3D } = await import('./store3d.js');
    if (!location.hash.startsWith('#store3d')) return;
    const el = $('#s3d'); el.innerHTML = '';
    stop3d = await open3D(el, { title: S.settings.storeName || '가게콕핏2', lines: [`오늘 매출 ${won(d.sales)}`, `${Number(ym.slice(5))}월 매출 ${won(t.sales)}`, `${Number(ym.slice(5))}월 영업이익 ${won(profit)}`, `영업이익률 ${t.sales ? Math.round(profit / t.sales * 100) + '%' : '-'}`] });
    if (!location.hash.startsWith('#store3d') && stop3d) { stop3d(); stop3d = null; }
  } catch (e) { console.warn('3d', e); $('#s3d') && ($('#s3d').innerHTML = `<div class="notice">3D 가게를 불러오지 못했어요. 인터넷 연결을 확인해 주세요. (${esc(e.message)})</div>`); }
}

function download(name, text, type) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
function dialog(title, html) { $('#dlgTitle').textContent = title; $('#dlgBody').innerHTML = html; if (!$('#dlg').open) $('#dlg').showModal(); }
function closeDialog() { if ($('#dlg').open) $('#dlg').close(); }
// 브라우저 확인창(confirm)은 일부 환경에서 자동 취소돼 버튼이 먹통처럼 보인다 → 앱 안에서 확인
function ask(msg, yes = '지우기') {
  return new Promise(res => {
    dialog('확인', `<p style="font-size:15px;margin:6px 0 2px">${esc(msg)}</p><div class="btns"><button class="btn line" id="ask-no">취소</button><button class="btn danger" id="ask-yes">${esc(yes)}</button></div>`);
    $('#ask-no').onclick = () => { closeDialog(); res(false); };
    $('#ask-yes').onclick = () => { closeDialog(); res(true); };
    $('#dlg').addEventListener('close', () => res(false), { once: true });
  });
}
$('#dlgClose').onclick = closeDialog;
$('header.top img').onclick = () => { location.hash = '#gate'; };
$('#fab').onclick = () => $('#fileReceipt').click();
$('#fileReceipt').onchange = ev => { onReceipt(ev.target.files[0]); ev.target.value = ''; };
boot();
