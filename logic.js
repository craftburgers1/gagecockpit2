// 가게콕핏2 — 계산 규칙(화면과 무관한 순수 함수). test.mjs 가 이 파일을 검사한다.
export const VERSION = '2.4.0'; // 버전은 여기 한 곳만. 모든 화면이 이 값을 읽는다.

export const SALES_TYPES = { hall: '홀', takeout: '포장', delivery: '배달', shop: '쇼핑' };

// 연결은 업체가 아니라 '종류'로 동작한다. side = 매출(sales) / 지출(expense)
export const CONN_TYPES = {
  pos:      { label: '포스(POS)',     icon: '🧾', side: 'sales',   salesType: 'hall' },
  delivery: { label: '배달앱',        icon: '🛵', side: 'sales',   salesType: 'delivery' },
  shop:     { label: '쇼핑몰',        icon: '🛍️', side: 'expense', salesType: 'shop' }, // 쇼핑몰은 구매처(지출)가 기본, 판매처면 매출로 바꿀 수 있음
  supply:   { label: '식자재/공급처', icon: '🥬', side: 'expense' },
  receipt:  { label: '오프라인 영수증', icon: '📷', side: 'expense' },
};

// 기본 예시(프리셋)일 뿐. 사용자는 아무 업체나 추가·삭제할 수 있다.
export const PRESETS = [
  { name: '토스포스', type: 'pos', side: 'sales', salesType: 'hall' },
  { name: 'OKPOS', type: 'pos', side: 'sales', salesType: 'hall' },
  { name: '유니온포스', type: 'pos', side: 'sales', salesType: 'hall' },
  { name: '배달의민족', type: 'delivery', side: 'sales', salesType: 'delivery' },
  { name: '쿠팡이츠', type: 'delivery', side: 'sales', salesType: 'delivery' },
  { name: '요기요', type: 'delivery', side: 'sales', salesType: 'delivery' },
  { name: '땡겨요', type: 'delivery', side: 'sales', salesType: 'delivery' },
  { name: '쿠팡', type: 'shop', side: 'expense' },
  { name: '네이버쇼핑', type: 'shop', side: 'expense' },
  { name: '지마켓', type: 'shop', side: 'expense' },
  { name: '오프라인 영수증', type: 'receipt', side: 'expense' },
];

export const CATS = {
  variable: ['식자재', '포장·소모품', '비품·설비', '수수료·광고', '기타'],
  fixed: ['임대·관리비', '공과금', '인건비', '세무·보험'],
  personal: ['생활비'],
};
export const LOWEST_PRICE_CATS = ['식자재', '포장·소모품']; // 쿠팡 최저가 버튼은 이 두 카테고리에만

export function allCats(custom = []) {
  const g = { variable: [...CATS.variable], fixed: [...CATS.fixed], personal: [...CATS.personal] };
  for (const c of custom) if (g[c.group] && !g[c.group].includes(c.name)) g[c.group].push(c.name);
  return g;
}

// 적요(메모) 단어로 카테고리 추천. LED·조명 같은 설비는 식자재가 아니다.
const RULES = [
  [/LED|엘이디|전구|조명|형광등|램프|멀티탭|콘센트|전선|공구|드라이버|선반|의자|테이블|냉장고|냉동고|에어컨|선풍기|청소기|모니터|프린터|가스레인지|튀김기|그릴/i, '비품·설비'],
  [/용기|포장|봉투|비닐|종이컵|컵홀더|빨대|냅킨|물티슈|위생랩|랩|호일|위생장갑|장갑|세제|키친타월|휴지|소모품/, '포장·소모품'],
  [/수수료|광고|중개/, '수수료·광고'],
  [/월세|임대|관리비/, '임대·관리비'],
  [/전기요금|가스요금|수도|통신|인터넷|공과금/, '공과금'],
  [/급여|알바|인건비|월급/, '인건비'],
  [/세무|보험|4대/, '세무·보험'],
];
export function suggestCat(memo) {
  for (const [re, c] of RULES) if (re.test(memo || '')) return c;
  return null;
}
// 식자재로 들어갔는데 메모가 다른 카테고리를 가리키면 '분류 확인 필요'
export function misclassified(e) {
  if (e.kind !== 'expense' || e.category !== '식자재') return false;
  const s = suggestCat(e.memo);
  return !!s && s !== '식자재';
}

export const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const ymOf = date => date.slice(0, 7);
export function addMonths(ym, n) { const [y, m] = ym.split('-').map(Number); return ymd(new Date(y, m - 1 + n, 1)).slice(0, 7); }
export function daysIn(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); }
export function clampDay(ym, day) { return `${ym}-${String(Math.min(Math.max(1, day | 0), daysIn(ym))).padStart(2, '0')}`; }

// 월 선택 목록: 기록에서 중복 없이 한 번만, 최신순. 이번 달은 항상 포함.
export function monthList(entries, thisYm) {
  return [...new Set([thisYm, ...entries.map(e => ymOf(e.date))])].sort().reverse();
}

// 고정비: 템플릿 1개 = 그 달 1건. 문서 id 가 정해져 있어 몇 번 불러도 중복이 생기지 않는다. 이름은 원래 이름 그대로.
export const fixedId = (tplId, ym) => `fx_${tplId}_${ym}`;
export function fixedEntriesFor(templates, ym, existingIds) {
  return templates.filter(t => !existingIds.has(fixedId(t.id, ym))).map(t => ({
    id: fixedId(t.id, ym), date: clampDay(ym, t.day), kind: 'expense', category: t.category, scope: 'store',
    amount: Number(t.amount) || 0, memo: t.name, fixedTpl: t.id, status: 'confirmed', by: 'owner',
  }));
}

// 확정 + 오늘까지 = 실제. 오늘 이후 날짜(앞으로 나갈 고정비 등)는 실제에 섞지 않는다.
export const isActual = (e, today) => e.status === 'confirmed' && e.date <= today;

export function sum(list) { return list.reduce((s, e) => s + (Number(e.amount) || 0), 0); }

export function dayTotals(entries, date, today) {
  const a = entries.filter(e => e.date === date && isActual(e, today));
  const sales = sum(a.filter(e => e.kind === 'sales'));
  const expense = sum(a.filter(e => e.kind === 'expense' && e.scope !== 'personal'));
  const personal = sum(a.filter(e => e.kind === 'expense' && e.scope === 'personal'));
  return { sales, expense, net: sales - expense, personal };
}

export function monthTotals(entries, ym, today) {
  const a = entries.filter(e => ymOf(e.date) === ym && isActual(e, today));
  const store = a.filter(e => e.kind === 'expense' && e.scope !== 'personal');
  return { sales: sum(a.filter(e => e.kind === 'sales')), expense: sum(store), fixed: sum(store.filter(e => e.fixedTpl)), list: a };
}

// 지난 2개월 모두 확정 기록이 있어야 월말 예측을 한다. 아니면 null → '과거 데이터 부족'
export function forecast(entries, today) {
  const ym = ymOf(today);
  const has = m => entries.some(e => e.status === 'confirmed' && ymOf(e.date) === m);
  if (!has(addMonths(ym, -1)) || !has(addMonths(ym, -2))) return null;
  const day = Number(today.slice(8)), dim = daysIn(ym);
  const t = monthTotals(entries, ym, today);
  const fixedAll = sum(entries.filter(e => ymOf(e.date) === ym && e.fixedTpl && e.status === 'confirmed'));
  const sales = Math.round(t.sales / day * dim);
  const expense = Math.round((t.expense - t.fixed) / day * dim) + fixedAll;
  return { sales, expense, net: sales - expense };
}

// 매출 합계는 업체가 아니라 매출 구분(홀/포장/배달/쇼핑) 기준
export function salesByType(list) {
  const out = {};
  for (const e of list) if (e.kind === 'sales') out[e.salesType || 'hall'] = (out[e.salesType || 'hall'] || 0) + (Number(e.amount) || 0);
  return out;
}

export function byCategory(list) {
  const out = {};
  for (const e of list) if (e.kind === 'expense' && e.scope !== 'personal') out[e.category] = (out[e.category] || 0) + (Number(e.amount) || 0);
  return out;
}

// 이번 달 카테고리가 지난 2개월 평균의 1.5배를 넘으면 이상 징후
export function spikes(entries, today) {
  if (!forecast(entries, today)) return [];
  const ym = ymOf(today);
  const cur = byCategory(monthTotals(entries, ym, today).list);
  const p1 = byCategory(entries.filter(e => ymOf(e.date) === addMonths(ym, -1) && e.status === 'confirmed'));
  const p2 = byCategory(entries.filter(e => ymOf(e.date) === addMonths(ym, -2) && e.status === 'confirmed'));
  return Object.keys(cur).filter(c => { const avg = ((p1[c] || 0) + (p2[c] || 0)) / 2; return avg > 0 && cur[c] > avg * 1.5; })
    .map(c => ({ category: c, now: cur[c], avg: ((p1[c] || 0) + (p2[c] || 0)) / 2 }));
}

// 간소화 복식 장부(세무 신고용 아님): 거래 1건 → 차변/대변 한 줄
export function journal(e) {
  const acct = e.pay === '카드' ? '미지급금(카드)' : '현금·예금';
  if (e.kind === 'sales') return { debit: '현금·예금', credit: `매출(${SALES_TYPES[e.salesType] || '홀'})`, amount: e.amount };
  if (e.scope === 'personal') return { debit: `인출금(${e.category})`, credit: acct, amount: e.amount };
  return { debit: `비용(${e.category})`, credit: acct, amount: e.amount };
}

export function toCSV(entries, connName) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['날짜', '구분', '매출구분/카테고리', '가게/개인', '금액', '결제', '연결', '메모', '상태', '입력'];
  const rows = entries.slice().sort((a, b) => a.date.localeCompare(b.date)).map(e => [e.date, e.kind === 'sales' ? '매출' : '지출',
    e.kind === 'sales' ? SALES_TYPES[e.salesType] || '홀' : e.category, e.scope === 'personal' ? '개인' : '가게', e.amount, e.pay || '',
    connName(e.conn), e.memo, e.status === 'confirmed' ? '확정' : '확인 대기', e.by === 'muse' || e.by === 'agent' ? '에이전트' : '사장님']);
  return '﻿' + [head, ...rows].map(r => r.map(q).join(',')).join('\n');
}

// 달력 칸에 들어갈 짧은 금액: 1만 이상은 '83만'·'2.3만', 그 아래는 '9,500'
export function compactWon(n) {
  const a = Math.abs(Math.round(Number(n) || 0));
  if (a < 10000) return a.toLocaleString('ko-KR');
  const m = a / 10000;
  return (m < 10 ? Math.round(m * 10) / 10 : Math.round(m)).toLocaleString('ko-KR') + '만';
}

// 월 달력: 일요일 시작, 앞뒤 빈칸은 null, 7칸씩
export function monthGrid(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lead = new Date(y, m - 1, 1).getDay(), dim = daysIn(ym);
  const cells = Array(lead).fill(null).concat(Array.from({ length: dim }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`));
  while (cells.length % 7) cells.push(null);
  return cells;
}

// ───────── v2.3 검색: 품목·매출/매입·날짜·카테고리·가게/개인. 저장할 때 kw(검색어 배열)도 같이 넣어 Firestore에서도 찾을 수 있게 ─────────
// 품목 = 메모의 첫 낱말(괄호·'(지난달 복사)' 접두 제외)
export function itemWord(memo) {
  const m = String(memo || '').replace(/^(?:\s*[(（]\s*지난\s*달\s*복사\s*[)）])+\s*/, '').replace(/[(（][^)）]*[)）]/g, ' ').trim();
  return m.split(/\s+/)[0] || '';
}
export function keywords(e) {
  const words = String(e.memo || '').toLowerCase().replace(/[(),·/]/g, ' ').split(/\s+/).filter(w => w.length > 1);
  return [...new Set([e.kind, e.scope || 'store', e.category, e.date, ymOf(e.date || ''), itemWord(e.memo).toLowerCase(), ...words].filter(Boolean))].slice(0, 30);
}
// f = { q, kind: 'sales'|'expense'|'', cat, scope: 'store'|'personal'|'', from, to }  (확정·확인 대기 모두, 영수증 '분류 전'은 제외)
export function searchEntries(entries, f = {}) {
  const q = String(f.q || '').trim().toLowerCase();
  return entries.filter(e => e.status !== 'receipt'
    && (!f.kind || e.kind === f.kind)
    && (!f.cat || e.category === f.cat)
    && (!f.scope || (e.scope || 'store') === f.scope)
    && (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to)
    && (!q || [e.memo, e.category, e.date].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date));
}
// 품목별 합계(많이 쓴 순)
export function byItem(list) {
  const out = {};
  for (const e of list) { const w = itemWord(e.memo) || e.category || '기타'; out[w] = (out[w] || 0) + (Number(e.amount) || 0); }
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
}

// 에이전트 항목 중복: 같은 날·같은 구분·같은 금액에, 같은 연결(출처) — 연결이 없으면 같은 카테고리. 영수증 '분류 전'은 비교하지 않는다.
export const dupOf = (entries, e) => entries.find(x => x.id !== e.id && x.status !== 'receipt' && x.date === e.date && x.kind === e.kind
  && x.amount === e.amount && (e.conn ? x.conn === e.conn : x.category === e.category));
