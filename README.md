# 가게콕핏2 — 스마트 가계부

오늘 매출·지출·순이익을 3초에 보는 가게 조종석. 기존 가게콕핏(BUSINESS 저장소)과 완전히 별개인 새 앱입니다.

- 앱 안에는 AI가 없습니다. 수집·입력·분류는 **Muse 에이전트**가 밖에서 하고([muse-agent.txt](muse-agent.txt)), 사장님은 확인만 합니다.
- 연결은 업체가 아니라 종류(포스·배달앱·쇼핑몰·식자재/공급처·영수증) 기준이며, 어떤 업체든 추가·삭제할 수 있습니다.
- 간소화 장부는 운영 참고용이며 세무 신고용이 아닙니다.

## 구성
빌드 없는 정적 웹앱(GitHub Pages) + 새 Firebase 프로젝트 `gagecockpit2`(구글 로그인, Firestore).
`firebase-config.js` 가 비어 있으면 체험 모드(이 기기 localStorage)로만 동작합니다.

- `logic.js` 계산 규칙(버전 `VERSION` 은 여기 한 곳) · `app.js` 화면 · `store.js` 저장
- `firestore.rules` Firestore 보안 규칙(콘솔에 붙여 넣기)
- 점검: `node test.mjs`
