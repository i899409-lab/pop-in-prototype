POP-IN 프로토타입 — Netlify 배포 안내
=====================================

이 폴더에는 index.html, style.css, script.js 세 파일만 있으면 됩니다.
러버블이나 다른 빌드 도구 없이 바로 웹에 올릴 수 있는 순수 HTML/CSS/JS입니다.

[방법 1] Netlify Drop — 가장 빠름, 계정 없어도 가능
1. 브라우저에서 app.netlify.com/drop 접속
2. 이 폴더(압축 푼 상태, index.html이 최상위에 보이는 폴더)를 그대로 화면에 드래그
3. 몇 초 뒤 바로 live 링크가 생성됨 (예: random-name.netlify.app)
4. 나중에 이름을 바꾸고 싶으면 Netlify 계정 로그인 후 Site settings에서 사이트 이름 변경 가능

[방법 2] GitHub 연동 — 기존에 쓰던 러버블+GitHub 방식과 동일한 흐름
1. GitHub에 새 레포 생성 (예: pop-in-prototype)
2. 이 폴더의 파일들을 그대로 레포에 업로드 (커밋)
3. Netlify 로그인 → "Add new site" → "Import an existing project" → GitHub 레포 선택
4. Build command는 비워두고, Publish directory는 "/" (루트)로 설정 → Deploy
5. 이후 GitHub에 새로 커밋할 때마다 Netlify가 자동으로 재배포함

확인된 동작
- 랜딩 화면 → 아바타 입장 애니메이션 → 4존 아이소메트릭 맵
- 웰컴존 / 쇼룸존(제품 클릭 시 상세) / 포토존(인증샷 PNG 다운로드) / 미션굿즈존(퀴즈 → 쿠폰 코드 발급)
- 미션 완료 시 "상설 아카이브" 안내 토스트 표시
- 모바일 터치, 데스크톱 클릭 모두 지원 (반응형)

수정하고 싶은 부분이 있으면 script.js 상단의 products, quiz 배열과
index.html 안의 텍스트만 바꾸면 됩니다.
