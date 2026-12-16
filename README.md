# 큐닷 채용 페이지

https://careers.quedot.kr — GitHub Pages 가 `main` 브랜치를 그대로 배포한다.

## 문구를 고칠 때

1. 로컬 서버를 띄우고(`python3 -m http.server 4173`) `http://localhost:4173/?edit=1` 에서 고친 뒤 **저장(JSON)** 으로 받은 파일을 `content.json` 에 덮어쓴다.
2. `node scripts/build.mjs` 를 실행한다. `index.html`, `jobs/*`, `404.html`, `sitemap.xml` 이 갱신된다.
3. 바뀐 파일을 모두 함께 올린다.

2번을 빼먹어도 방문자 화면에는 새 문구가 보이지만, 검색엔진과 카카오톡 미리보기는 옛 문구를 읽는다.
최신 상태인지는 `node scripts/build.mjs --check` 로 확인한다.
PR 과 `main` 푸시 때 GitHub Actions 의 "빌드 확인" 이 같은 검사를 돌린다. 실패하면 2번을 실행하고 바뀐 파일을 올린다. 배포를 막지는 않는다.

`jobs/` 아래 파일과 `404.html` 은 생성된 파일이라 직접 고치지 않는다. `index.html` 의 `ld-page`(직무 목록 구조화 데이터)와 연혁의 `datetime` 도 빌드가 채운다. 틀은 `scripts/build.mjs`, 직무 내용은 `index.html` 의 `JOBS` 에 있다.

`/jobs/` 는 홈의 채용 목록(`/#jobs`)으로 보낸다.

## 직무를 마감할 때

목록의 상태 문구를 `마감` 으로 바꾸고 빌드한다. 해당 페이지는 검색 제외(noindex) 처리되고 사이트맵과 다른 직무 링크에서 빠진다.

## 채용 구조화 데이터(JobPosting)

실제로 모집 중인 것이 확인된 직무만 `scripts/build.mjs` 의 `JOB_POSTING` 에 적는다. 기본값은 꺼짐이다.

## 방문 분석(Microsoft Clarity)

`quedot-careers` 프로젝트(ID `zttva5dlsj`)에 쌓인다. 태그는 `index.html` 의 `clarity-tag` 한 곳에 있고 빌드가 나머지 페이지에 복사한다.
`careers.quedot.kr` 에서만 켜지므로 로컬이나 편집 모드는 녹화되지 않는다.
