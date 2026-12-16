// 채용 페이지 정적 빌드. 외부 패키지 없이 Node 18 이상에서 실행한다.
//
//   node scripts/build.mjs          생성해서 파일에 쓴다
//   node scripts/build.mjs --check  파일이 최신인지 확인만 한다 (다르면 종료 코드 1)
//
// 하는 일
//   1. content.json 의 문구와 링크를 index.html 에 새겨 넣는다 (검색엔진이 JS 없이 같은 문구를 읽게)
//   2. index.html 의 JOBS 로 jobs/<키>/index.html 을 만든다
//   3. jobs/index.html(홈의 채용 목록으로 이동), 404.html, sitemap.xml 을 만든다
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://careers.quedot.kr';
const CHECK = process.argv.includes('--check');

// JobPosting 구조화 데이터를 넣을 직무. 지금 실제로 모집 중인지 확인된 것만 적는다.
// 값은 공고를 처음 올린 날짜. 마감된 직무에 남아 있으면 구글 정책 위반이므로 바로 뺀다.
// 예: { sales: '2026-06-09' }   (5개 직무 모두 2026-06-09 에 처음 올라갔다)
const JOB_POSTING = {};

const read = p => readFileSync(join(ROOT, p), 'utf8');
const strip = s => s.replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const esc = s => strip(s).replace(/&(?!\w+;|#)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const ld = (o, id) => `<script type="application/ld+json"${id ? ` id="${id}"` : ''}>\n${JSON.stringify(o, null, 2).replace(/</g, '\\u003c')}\n</script>`;
const must = (m, what) => { if (!m) throw new Error(`index.html 에서 찾을 수 없음: ${what}`); return m; };

// data-edit="key" 요소의 안쪽을 value 로 바꾼다. 같은 태그가 중첩돼도 짝을 맞춘다.
function setInner(html, key, value) {
  const open = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bdata-edit="${key.replace(/\./g, '\\.')}"[^>]*>`).exec(html);
  if (!open) { console.warn(`경고: content.json 의 "${key}" 가 index.html 에 없음`); return html; }
  const start = open.index + open[0].length;
  const tag = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'g');
  tag.lastIndex = start;
  for (let depth = 1, m; (m = tag.exec(html));) {
    depth += m[1] ? -1 : 1;
    if (!depth) {
      const text = open[0].includes('data-edit-rich') ? value : value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      return html.slice(0, start) + text + html.slice(m.index);
    }
  }
  throw new Error(`"${key}" 의 닫는 태그를 찾을 수 없음`);
}

// 편집기의 setJobPath 와 같은 규칙: "sales.lead", "sales.block.0.items", "sales.block.3.step.2"
function setJob(jobs, path, value) {
  const [job, field, i, part, n] = path.split('.');
  if (!jobs[job]) return;
  if (field !== 'block') { jobs[job][field] = value; return; }
  const b = jobs[job].blocks[+i];
  if (!b) return;
  if (part === 'items') b.items = value;
  else if (part === 'step') b.process[+n] = value;
  else b[part] = value;
}

const content = JSON.parse(read('content.json'));

// 1. index.html
let index = read('index.html');
for (const [k, v] of Object.entries(content.dom)) index = setInner(index, k, v);
index = index.replace(/<a\b[^>]*>/g, a => {
  const url = content.links[/data-href="(\w+)"/.exec(a)?.[1]];
  return url ? a.replace(/(\s)href="[^"]*"/, (_, sp) => `${sp}href="${url.replace(/&(?!amp;)/g, '&amp;')}"`) : a;
});
// 연혁의 <time>: "2025.01" 같은 문구에서 기계가 읽는 datetime 을 맞춘다
index = index.replace(/<time\b[^>]*data-edit="([\w.]+)"[^>]*>/g, (t, k) => {
  const d = /(\d{4})(?:\D+(\d{1,2}))?/.exec(strip(content.dom[k] ?? ''));
  return d ? t.replace(/datetime="[^"]*"/, `datetime="${d[1]}${d[2] ? `-${d[2].padStart(2, '0')}` : ''}"`) : t;
});

// 2. 직무 페이지
const jobs = vm.runInNewContext(`(${must(/const JOBS=(\{[\s\S]*?\n\});/.exec(index), 'JOBS')[1]})`);
for (const [k, v] of Object.entries(content.jobs)) setJob(jobs, k, v);

const pick = (re, what) => must(re.exec(index), what)[0];
// 하위 폴더에서도 통하도록 상대 주소를 루트 기준으로 바꾼다
const rebase = s => s.replace(/href="#top"/g, 'href="/"').replace(/href="#/g, 'href="/#').replace(/src="assets\//g, 'src="/assets/');
const style = pick(/<style>[\s\S]*?<\/style>/, 'style');
const font = pick(/<link rel="preconnect"[\s\S]*?<\/noscript>/, '폰트 링크');
const clarity = pick(/<script id="clarity-tag">[\s\S]*?<\/script>/, 'Clarity 태그');
const header = rebase(pick(/<header class="nav"[\s\S]*?<\/header>/, 'header'));
const footer = rebase(pick(/<footer>[\s\S]*?<\/footer>/, 'footer'));
const [org, site] = JSON.parse(must(/id="ld-site">([\s\S]*?)<\/script>/.exec(index), 'ld-site')[1])['@graph'];
const dom = k => strip(content.dom[k] ?? '');
const closed = k => /마감|종료/.test(`${jobs[k].status} ${dom(`joblist.${k}.status`)}`);
const perks = Object.keys(content.dom).filter(k => /^ben\.\d+\.h$/.test(k)).map(k => k.slice(0, -2)); // 복지 항목
const order = [...index.matchAll(/data-job="(\w+)"/g)].map(m => m[1]);
const opened = order.filter(k => !closed(k));

const webPage = (url, name, description, more) => ({
  '@type': 'WebPage', '@id': `${url}#webpage`, url, name, description, inLanguage: 'ko-KR',
  isPartOf: { '@id': site['@id'] }, about: { '@id': org['@id'] },
  primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE}/assets/og.png`, width: 1200, height: 630 }, ...more,
});

// 홈: 이 페이지와 열려 있는 직무 목록
const homeTitle = must(/<title>([^<]*)/.exec(index), 'title')[1];
const homeDesc = must(/<meta name="description" content="([^"]*)"/.exec(index), 'description')[1];
must(/id="ld-page"/.exec(index), 'ld-page');
index = index.replace(/<script type="application\/ld\+json" id="ld-page">[\s\S]*?<\/script>/, () => ld({
  '@context': 'https://schema.org',
  ...webPage(`${SITE}/`, homeTitle, homeDesc, {
    mainEntity: {
      '@type': 'ItemList', name: '큐닷 채용 직무', numberOfItems: opened.length,
      itemListElement: opened.map((k, i) => ({ '@type': 'ListItem', position: i + 1, name: strip(jobs[k].title), url: `${SITE}/jobs/${k}/` })),
    },
  }),
}, 'ld-page'));

const page = ({ title, desc, url, noindex, head = '', main }) => `<!DOCTYPE html>
<!-- scripts/build.mjs 가 만든 파일. 직접 고치지 말고 index.html 이나 content.json 을 고친 뒤 빌드한다. -->
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
${desc ? `<meta name="description" content="${esc(desc)}">\n` : ''}<meta name="robots" content="${noindex ? 'noindex' : 'index, follow, max-image-preview:large, max-snippet:-1'}">
${url ? `<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="큐닷 채용">
<meta property="og:locale" content="ko_KR">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="큐닷 채용. 쇼핑 속 질문에 마침표를 찍는 팀, 큐닷">
<meta name="twitter:card" content="summary_large_image">
` : ''}<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" href="/assets/icon-144.png" sizes="144x144">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0A1A3F">
${head}${clarity}
${font}
${style}
</head>
<body>
<a class="skip" href="#main">본문으로 건너뛰기</a>
${header}

<main id="main" tabindex="-1">
${main}
</main>

${footer}

<script>
const nav=document.getElementById('nav');
addEventListener('scroll',()=>nav.classList.toggle('scrolled',scrollY>10));
const burger=document.getElementById('burger'),links=document.getElementById('navlinks');
burger.addEventListener('click',()=>{burger.setAttribute('aria-expanded',links.classList.toggle('show'));burger.classList.toggle('x')});
// content.json 만 올리고 빌드를 잊어도 방문자에게는 최신 문구가 보이게 한다
fetch('/content.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(c=>{ if(!c)return;
  const t={...c.dom,...c.jobs}; document.querySelectorAll('[data-edit]').forEach(el=>{ const v=t[el.dataset.edit]; if(v!=null) el.hasAttribute('data-edit-rich')?el.innerHTML=v:el.textContent=v; });
  document.querySelectorAll('[data-href]').forEach(a=>{ const u=c.links[a.dataset.href]; if(u) a.href=u; });
}).catch(()=>{});
</script>
</body>
</html>
`;

function block(key, b, i) {
  const k = `${key}.block.${i}`;
  let body = '';
  if (b.items != null || b.ul) body = `<ul data-edit="${k}.items" data-edit-rich>${b.items ?? b.ul.map(x => `<li>${x}</li>`).join('')}</ul>`;
  else if (b.process) body = `<ol class="m-process">${b.process.map((s, n) => `<li><span class="step" data-edit="${k}.step.${n}">${s}</span>${n < b.process.length - 1 ? '<span class="ar" aria-hidden="true">→</span>' : ''}</li>`).join('')}</ol>`;
  else if (b.p != null) body = `<p data-edit="${k}.p">${b.p}</p>`;
  return `    <section class="m-block" aria-labelledby="s-${i}"><h2 id="s-${i}" data-edit="${k}.h">${b.h}</h2>${body}</section>`;
}

function jobPage(key) {
  const j = jobs[key], url = `${SITE}/jobs/${key}/`, posted = !closed(key) && JOB_POSTING[key];
  const title = strip(j.title), sum = dom(`joblist.${key}.p`);
  const address = `${org.address.addressRegion} ${org.address.addressLocality} ${org.address.streetAddress}`;
  const pageTitle = `${title} 채용 | 큐닷 · 육아 커머스 스타트업 프리더스`;
  const desc = `큐닷(주식회사 프리더스) ${title} 채용. ${sum}. 하는 일, 우대 경험, 채용 절차와 지원 방법을 확인하세요.`;
  const graph = [org, site, webPage(url, pageTitle, desc, { breadcrumb: { '@id': `${url}#breadcrumb` } }), {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: '큐닷 채용', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: title, item: url },
    ],
  }];
  if (posted) graph.push({
    '@type': 'JobPosting',
    title,
    description: `<p>${j.lead}</p>` + j.blocks.map(b => `<p>${b.h}</p>` + (b.items != null || b.ul ? `<ul>${b.items ?? b.ul.map(x => `<li>${x}</li>`).join('')}</ul>` : `<p>${b.p ?? b.process.join(', ')}</p>`)).join(''),
    datePosted: posted,
    url,
    mainEntityOfPage: { '@id': `${url}#webpage` },
    identifier: { '@type': 'PropertyValue', name: org.legalName, value: key },
    directApply: false, // 지원은 외부 폼에서 받는다
    hiringOrganization: { '@type': 'Organization', '@id': org['@id'], name: `${org.legalName} (큐닷)`, sameAs: org.url, logo: org.logo },
    jobLocation: { '@type': 'Place', address: org.address },
  });
  const others = opened.filter(k => k !== key);
  return page({
    title: pageTitle, desc, url, noindex: closed(key),
    head: ld({ '@context': 'https://schema.org', '@graph': graph }) + '\n',
    main: `<article aria-labelledby="job-title">
  <header class="jp-head">
    <div class="jp-in">
      <nav class="jp-crumb" aria-label="현재 위치"><ol><li><a href="/">큐닷 채용</a></li><li aria-current="page">${title}</li></ol></nav>
      <h1 id="job-title" data-edit="${key}.title">${title}</h1>
      <p class="jp-sum" data-edit="joblist.${key}.p">${sum}</p>
    </div>
  </header>
  <div class="jp-in jp-body">
    <p class="lead" data-edit="${key}.lead" data-edit-rich>${j.lead}</p>
    <dl class="jp-facts">
      <dt>회사</dt><dd>${org.legalName} (큐닷)</dd>
      <dt>근무지</dt><dd><address>${address}</address></dd>
      <dt>모집 상태</dt><dd data-edit="${key}.status">${j.status}</dd>${posted ? `
      <dt>게시일</dt><dd><time datetime="${posted}">${posted.replace(/-/g, '.')}</time></dd>` : ''}
    </dl>
${j.blocks.map((b, i) => block(key, b, i)).join('\n')}
    <section class="m-block" aria-labelledby="s-about"><h2 id="s-about">큐닷은 이런 회사예요</h2><p data-edit="faq.a.0" data-edit-rich>${content.dom['faq.a.0']}</p></section>
    <section class="m-block" aria-labelledby="s-perks"><h2 id="s-perks">근무 환경</h2><ul>
${perks.map(k => `      <li><b data-edit="${k}.h">${dom(`${k}.h`)}</b> <span data-edit="${k}.p">${dom(`${k}.p`)}</span></li>`).join('\n')}
    </ul></section>
    <div class="jp-apply">
      <a class="btn btn-primary" href="${content.links.apply}" target="_blank" rel="noopener" data-href="apply">바로 지원하기</a>
      <a class="btn btn-ghost" href="${content.links.consult}" target="_blank" rel="noopener" data-href="consult">가벼운 대화 신청하기</a>
    </div>
  </div>
</article>${others.length ? `
<nav class="jp-in jp-more" aria-labelledby="more-title">
  <h2 id="more-title">다른 직무도 보기</h2>
  <ul>
${others.map(k => `    <li><a href="/jobs/${k}/">${strip(jobs[k].title)}</a></li>`).join('\n')}
  </ul>
</nav>` : ''}`,
  });
}

const out = { 'index.html': index };
for (const key of order) out[`jobs/${key}/index.html`] = jobPage(key);

// 3. /jobs/ 는 홈의 채용 목록과 내용이 같아 따로 만들지 않고 홈으로 보낸다 (주소 끝을 지우고 들어온 사람용)
out['jobs/index.html'] = `<!DOCTYPE html>
<!-- scripts/build.mjs 가 만든 파일 -->
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>큐닷 채용 직무</title>
<link rel="canonical" href="${SITE}/">
<meta http-equiv="refresh" content="0; url=/#jobs">
</head>
<body>
<main><h1>큐닷 채용 직무</h1><p><a href="/#jobs">채용 직무 목록으로 이동</a></p></main>
</body>
</html>
`;

// 404, sitemap
out['404.html'] = page({
  title: '페이지를 찾을 수 없어요 | 큐닷 채용', noindex: true,
  main: `<header class="jp-head"><div class="jp-in">
  <h1>페이지를 찾을 수 없어요</h1>
  <p class="jp-sum">주소가 바뀌었거나 마감된 공고일 수 있어요. 지금 열려 있는 직무를 확인해 주세요.</p>
</div></header>
<div class="jp-in jp-body">
  <nav class="jp-more" aria-labelledby="more-title"><h2 id="more-title">채용 직무</h2><ul>
${opened.map(k => `    <li><a href="/jobs/${k}/">${strip(jobs[k].title)}</a></li>`).join('\n')}
  </ul></nav>
  <div class="jp-apply"><a class="btn btn-primary" href="/">채용 홈으로</a></div>
</div>`,
});

const onDisk = p => (existsSync(join(ROOT, p)) ? read(p) : null);
// lastmod: 내용이 바뀐 페이지만 오늘 날짜로 올리고, 그대로인 페이지는 기존 날짜를 유지한다
const oldMap = onDisk('sitemap.xml') ?? '';
const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const urls = ['index.html', ...opened.map(k => `jobs/${k}/index.html`)].map(p => {
  const loc = `${SITE}/${p.replace('index.html', '')}`;
  const prev = new RegExp(`<loc>${loc}</loc><lastmod>([^<]+)`).exec(oldMap)?.[1];
  return `  <url><loc>${loc}</loc><lastmod>${prev && out[p] === onDisk(p) ? prev : today}</lastmod></url>`;
});
out['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;

const changed = Object.keys(out).filter(p => out[p] !== onDisk(p));
if (CHECK) {
  console.log(changed.length ? `빌드가 필요함: ${changed.join(', ')}` : `최신 상태 (${Object.keys(out).length}개 파일)`);
  process.exit(changed.length ? 1 : 0);
}
for (const p of changed) { mkdirSync(dirname(join(ROOT, p)), { recursive: true }); writeFileSync(join(ROOT, p), out[p]); }
console.log(changed.length ? `갱신: ${changed.join(', ')}` : '바뀐 것 없음');
