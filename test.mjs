// node test.mjs — 계산 규칙 자체 점검 (알려진 문제 재발 방지)
import assert from 'node:assert/strict';
import * as L from './logic.js';

// LED 는 식자재가 아니다 (12/9 LED 오분류)
assert.equal(L.suggestCat('LED 전구 2개'), '비품·설비');
assert.equal(L.misclassified({ kind: 'expense', category: '식자재', memo: 'LED 조명' }), true);
assert.equal(L.misclassified({ kind: 'expense', category: '식자재', memo: '양파 10kg' }), false);

// 고정비: 같은 달 두 번 불러도 1건, 이름에 '(지난달 복사)' 같은 꼬리 없음
const tpl = [{ id: 'rent', name: '가게 임대료', category: '임대·관리비', amount: 1500000, day: 31 }];
const first = L.fixedEntriesFor(tpl, '2026-02', new Set());
assert.equal(first.length, 1);
assert.equal(first[0].date, '2026-02-28');
assert.equal(first[0].memo, '가게 임대료');
assert.equal(L.fixedEntriesFor(tpl, '2026-02', new Set(first.map(e => e.id))).length, 0);

// 월 목록 중복 없음
assert.deepEqual(L.monthList([{ date: '2026-12-01' }, { date: '2026-12-09' }, { date: '2026-11-03' }], '2026-12'), ['2026-12', '2026-11']);

// 오늘 실제 vs 앞으로 나갈 고정비 분리, 확인 대기는 실제에 안 들어감
const today = '2026-12-10';
const E = [
  { id: 1, date: today, kind: 'sales', amount: 300000, status: 'confirmed', salesType: 'hall' },
  { id: 2, date: today, kind: 'sales', amount: 99999, status: 'pending', salesType: 'delivery' },
  { id: 3, date: today, kind: 'expense', category: '식자재', amount: 50000, status: 'confirmed', scope: 'store' },
  { id: 4, date: today, kind: 'expense', category: '생활비', amount: 20000, status: 'confirmed', scope: 'personal' },
  { id: 5, date: '2026-12-25', kind: 'expense', category: '임대·관리비', amount: 1500000, status: 'confirmed', scope: 'store', fixedTpl: 'rent' },
];
assert.deepEqual(L.dayTotals(E, today, today), { sales: 300000, expense: 50000, net: 250000, personal: 20000 });
assert.equal(L.monthTotals(E, '2026-12', today).expense, 50000);

// 과거 2개월 미만이면 예측 없음
assert.equal(L.forecast(E, today), null);
const withHistory = E.concat([{ date: '2026-11-05', kind: 'sales', amount: 1, status: 'confirmed' }, { date: '2026-10-05', kind: 'sales', amount: 1, status: 'confirmed' }]);
const f = L.forecast(withHistory, today);
assert.equal(f.sales, 930000); // 300000 / 10일 * 31일
assert.equal(f.expense, 50000 / 10 * 31 + 1500000);

// 매출 합계는 구분 기준
assert.deepEqual(L.salesByType(E.filter(e => e.status === 'confirmed')), { hall: 300000 });
// 달력
assert.equal(L.compactWon(830000), '83만');
assert.equal(L.compactWon(23000), '2.3만');
assert.equal(L.compactWon(9500), '9,500');
const g = L.monthGrid('2026-12'); // 12/1 은 화요일
assert.equal(g[2], '2026-12-01'); assert.equal(g.length % 7, 0); assert.equal(g.filter(Boolean).length, 31);
console.log('ok — 모든 점검 통과');

// v2.3 검색
{
  const es = [
    { id: 'a', date: '2026-12-01', kind: 'expense', category: '식자재', scope: 'store', amount: 30000, memo: '양파 10kg (쿠팡)', status: 'confirmed' },
    { id: 'b', date: '2026-12-02', kind: 'expense', category: '생활비', scope: 'personal', amount: 5000, memo: '(지난달 복사) 양파 1망', status: 'confirmed' },
    { id: 'c', date: '2026-11-20', kind: 'sales', category: '홀', scope: 'store', amount: 500000, memo: '', status: 'confirmed' },
    { id: 'd', date: '2026-12-03', kind: 'expense', category: '식자재', scope: 'store', amount: 1, memo: '', status: 'receipt' },
  ];
  const S = L.searchEntries;
  assert.deepEqual(S(es, { q: '양파' }).map(e => e.id), ['b', 'a']);
  assert.deepEqual(S(es, { q: '양파', scope: 'store' }).map(e => e.id), ['a']);
  assert.deepEqual(S(es, { kind: 'sales' }).map(e => e.id), ['c']);
  assert.deepEqual(S(es, { from: '2026-12-01', to: '2026-12-01' }).map(e => e.id), ['a']);
  assert.deepEqual(S(es, { cat: '식자재' }).map(e => e.id), ['a']);
  assert.equal(L.itemWord('(지난달 복사) (지난달 복사) 양파 1망'), '양파');
  assert.deepEqual(L.byItem(S(es, { kind: 'expense' })), [['양파', 35000]]);
  assert.ok(L.keywords(es[0]).includes('양파') && L.keywords(es[0]).includes('2026-12'));
  console.log('ok — v2.3 검색 점검 통과');
}

// v2.4 중복 가드
{
  const base = [{ id: 'a', date: '2026-12-10', kind: 'sales', amount: 300000, conn: 'pos1', category: '홀', status: 'confirmed' },
    { id: 'b', date: '2026-12-10', kind: 'expense', amount: 12000, conn: null, category: '식자재', status: 'confirmed' },
    { id: 'r', date: '2026-12-10', kind: 'expense', amount: 5000, category: '', status: 'receipt' }];
  assert.ok(L.dupOf(base, { id: 'x', date: '2026-12-10', kind: 'sales', amount: 300000, conn: 'pos1', category: '홀' }), 'same day/conn/amount = dup');
  assert.ok(!L.dupOf(base, { id: 'x', date: '2026-12-10', kind: 'sales', amount: 300000, conn: 'deli1', category: '홀' }), 'other channel is not dup');
  assert.ok(!L.dupOf(base, { id: 'x', date: '2026-12-09', kind: 'sales', amount: 300000, conn: 'pos1', category: '홀' }), 'other day is not dup');
  assert.ok(!L.dupOf(base, { id: 'x', date: '2026-12-10', kind: 'sales', amount: 300001, conn: 'pos1', category: '홀' }), 'other amount is not dup');
  assert.ok(L.dupOf(base, { id: 'x', date: '2026-12-10', kind: 'expense', amount: 12000, conn: null, category: '식자재' }), 'no conn: same category = dup');
  assert.ok(!L.dupOf(base, { id: 'x', date: '2026-12-10', kind: 'expense', amount: 5000, conn: null, category: '' }), 'receipt placeholder ignored');
  assert.ok(!L.dupOf(base, { ...base[0] }), 'an entry is not its own dup');
  console.log('ok — v2.4 중복 가드 점검 통과');
}
