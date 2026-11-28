// ==UserScript==
// @name         Frontia Episode Extractor
// @name:ko      프론티아 에피소드 추출기
// @namespace    https://github.com/Knotmoon23/frontia-episode-extractor
// @version      0.2.0
// @description  Export the episode you are editing in Frontia Studio to a single Markdown file.
// @description:ko 프론티아 스튜디오에서 편집 중인 에피소드를 md 파일 하나로 내려받습니다.
// @match        https://frontia.ai/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @license      MIT
// @homepageURL  https://github.com/Knotmoon23/frontia-episode-extractor
// @supportURL   https://github.com/Knotmoon23/frontia-episode-extractor/issues
// @updateURL    https://raw.githubusercontent.com/Knotmoon23/frontia-episode-extractor/main/episode-extractor.user.js
// @downloadURL  https://raw.githubusercontent.com/Knotmoon23/frontia-episode-extractor/main/episode-extractor.user.js
// ==/UserScript==

(function () {
  'use strict';

  // #region config
  const CONFIG = {
    pageWaitMs: 15000,          // 화면이 준비되기를 기다리는 한도
    pollMs: 100,                // 준비 확인 간격
    humanMin: 500, humanMax: 1000, // 클릭 사이 쉬는 시간(무작위)
    urlWatchMs: 500,            // 주소 확인 간격
    // 장 → 세부 항목 (설정 창·md 순서). 세부 항목이 없는 장은 빈 배열
    // 2026-11 스튜디오 개편 뒤 왼쪽 메뉴 순서: 기본 구성 · 미디어 · 프롤로그 · 에피소드 설정 · 고급기능
    sections: [
      ['world', []],
      ['character', ['charInfo', 'charImage']],
      ['media', ['bg', 'sit', 'video']],
      ['prologue', []],
      ['settings', ['ai', 'direction']],
      ['story', ['main', 'mainEnding', 'sub', 'subEnding']],
      ['eventPrompt', []],
      ['keyword', []],
      ['status', ['pinned', 'playerStatus', 'charStatus']],
      ['protagonist', []],
    ],
  };
  // #endregion config

  // #region i18n
  const I18N = {
    ko: {
      ui: { extract: '추출', settings: '설정', cancel: '취소', reading: '{name} 읽는 중… ({i}/{n})', done: '완료', failed: '읽지 못한 칸: {list}', lang: '언어', include: '담을 내용', details: '세부 항목', save: '저장', close: '닫기', title: '에피소드 추출기 설정', cancelled: '취소했습니다', notStudio: '작품 설정 화면에서 실행하세요' },
      ch: { world: '세계관', character: '캐릭터', media: '미디어', prologue: '프롤로그', settings: '에피소드 설정', story: '스토리 설계', eventPrompt: '이벤트 프롬프트', keyword: '키워드북', status: '상태값', protagonist: '주인공' },
      sub: { basePrompt: '기본 프롬프트', charInfo: '캐릭터 정보', charImage: '캐릭터 이미지', emotion: '감정', situation: '상황', bg: '배경 에셋', sit: '상황 에셋', video: '비디오', ai: 'AI 설정', direction: '연출 설정', main: '메인 이벤트', mainEnding: '메인 엔딩', sub: '서브 이벤트', subEnding: '서브 엔딩', promptMap: '이벤트별 프롬프트', pinned: '플레이용 상태값', playerStatus: '주인공 상태', charStatus: '캐릭터 상태' },
      f: { title: '제목', defaultPrologue: '대표 프롤로그', desc: '설명', scene: '연출 씬', secondScene: '고른 뒤 연출 씬', sceneGuide: '연출 방향', heroes: '주인공 프로필 선택', choices: '플레이 선택지', heroChoices: '주인공 선택지', mission: '주인공 미션', guide: '진행 가이드', playGuide: '플레이 가이드', prev: '이전 연결', direction: '디렉터의 연출', auto: '자동 생성', manual: '직접 연출', trigger: '이벤트 트리거', activeAt: '활성 가능한 시점', allSelected: '전체 선택', kwTrigger: '호출 트리거', kwDesc: '키워드 설명', statusType: '유형', number: '숫자', text: '문자', standard: '표준', free: '자유', rule: '출력 규칙', initial: '시작값', unit: '단위', range: '범위', heroName: '주인공 이름', useUserName: '플레이어 이름 사용', gender: '성별', male: '남성', female: '여성', noGender: '선택 안 함', heroIntro: '주인공 소개', heroTraits: '특징', charIntro: '캐릭터 소개', appear: '등장 방식', on: '켬', off: '끔' },
    },
    // 'zh-Hant','th','id','pt','en','es','ja' — 2단계에서 채운다. 비어 있는 키는 ko로 대신한다.
  };
  // #endregion i18n

  // #region md
  const isEmpty = v => v == null || String(v).trim() === '';
  function fenceFor(text) {
    let n = 4;
    for (const m of String(text).match(/`{4,}/g) || []) n = Math.max(n, m.length + 1);
    return '`'.repeat(n);
  }
  function codeBlock(text) { const f = fenceFor(text); return f + 'text\n' + text + '\n' + f; }
  // 코드 블록 밖에 쓰는 작품 값(이름·제목·선택지·트리거 등)은 md 기호를 글자로 만든다. 줄바꿈은 공백으로.
  function esc(v) {
    let t = String(v == null ? '' : v).split(/\r?\n/).join(' ').replace(/[\\`*_\[\]<>!#]/g, '\\$&');
    t = t.replace(/^(\d+)\./, '$1\\.').replace(/^[-+]/, '\\$&');
    return t;
  }

  // 읽은 자료(D) → md 글자. D에 없는 장·항목은 아예 쓰지 않는다.
  function buildMd(D, T) {
    const out = [];
    const push = s => { if (s !== '' && s != null) out.push(s); };
    const long = (label, text) => { if (!isEmpty(text)) { push(label); push(codeBlock(text)); } };
    const numbered = (label, arr) => {
      const rows = (arr || []).map((v, i) => isEmpty(v) ? null : `${i + 1}. ${esc(v)}`).filter(Boolean);
      if (rows.length) { push(label); push(rows.join('\n')); }
    };
    const bullets = rows => { rows = rows.filter(Boolean); if (rows.length) push(rows.join('\n')); };
    const f = T.f, s = T.sub;

    push('# ' + esc(D.title));

    if (D.world && !isEmpty(D.world.basePrompt)) {
      push('## ' + T.ch.world);
      push('### ' + s.basePrompt); push(codeBlock(D.world.basePrompt));
    }

    if (D.character) {
      const c = D.character, parts = [];
      if ((c.info || []).some(x => !isEmpty(x.text) || !isEmpty(x.intro))) parts.push(() => {
        push('### ' + s.charInfo);
        for (const x of c.info) {
          if (isEmpty(x.text) && isEmpty(x.intro)) continue;
          push('#### ' + esc(x.name));
          bullets([(x.appear || []).length ? `- ${f.appear}: ${x.appear.map(esc).join(' · ')}` : '']);
          if (!isEmpty(x.text)) push(codeBlock(x.text));
          long(f.charIntro, x.intro);
        }
      });
      if ((c.emotions || []).length || (c.situations || []).length) parts.push(() => {
        push('### ' + s.charImage);
        if ((c.emotions || []).length) { push('#### ' + s.emotion); push(c.emotions.map(x => '- ' + esc(x)).join('\n')); }
        if ((c.situations || []).length) { push('#### ' + s.situation); push(c.situations.map(x => '- ' + esc(x)).join('\n')); }
      });
      if (parts.length) { push('## ' + T.ch.character); parts.forEach(p => p()); }
    }

    if (D.media) {
      const parts = [];
      for (const [k, key] of [['bg', 'bg'], ['sit', 'sit'], ['video', 'video']]) {
        const names = D.media[key] || [];
        if (names.length) parts.push(() => { push('### ' + s[k]); push(names.map(x => '- ' + esc(x)).join('\n')); });
      }
      if (parts.length) { push('## ' + T.ch.media); parts.forEach(p => p()); }
    }

    if ((D.prologue || []).length) {
      push('## ' + T.ch.prologue);
      for (const p of D.prologue) {
        push('### ' + esc(p.title) + (p.isDefault ? ` (${f.defaultPrologue})` : ''));
        bullets([(p.heroes || []).length ? `- ${f.heroes}: ${p.heroes.map(esc).join(', ')}` : '']);
        long(f.desc, p.desc);
        long(f.scene, p.scene);
        long(f.secondScene, p.secondScene);
        numbered(f.choices, p.choices);
        long(f.mission, p.mission);
        long(f.guide, p.guide);
        long(f.playGuide, p.playGuide);
      }
    }

    if (D.settings) {
      const parts = [];
      for (const k of ['ai', 'direction']) {
        const rows = (D.settings[k] || []).filter(x => !isEmpty(x.value)).map(x => `- ${esc(x.label)}: ${esc(x.value)}`);
        if (rows.length) parts.push(() => { push('### ' + s[k]); push(rows.join('\n')); });
      }
      if (parts.length) { push('## ' + T.ch.settings); parts.forEach(p => p()); }
    }

    if (D.story) {
      const st = D.story, parts = [];
      const ev = (e, withHero, subKind) => {
        push('#### ' + esc(e.name));
        const b = [];
        if ((e.prev || []).length) b.push(`- ${f.prev}: ${e.prev.map(esc).join(', ')}`);
        if (subKind && e.activeAt) b.push(`- ${f.activeAt}: ${e.activeAt === 'all' ? f.allSelected : e.activeAt.map(esc).join(', ')}`);
        b.push(`- ${f.direction}: ${e.manual ? f.manual : f.auto}`);
        bullets(b);
        long(f.trigger, e.trigger);
        long(e.manual ? f.scene : f.sceneGuide, e.scene);
        if (withHero) numbered(f.heroChoices, e.choices);
        long(f.mission, e.mission);
        long(f.guide, e.guide);
      };
      for (const [key, withHero, subKind] of [['main', true, false], ['mainEnding', false, false], ['sub', true, true], ['subEnding', false, true]]) {
        if ((st[key] || []).length) parts.push(() => { push('### ' + s[key]); st[key].forEach(e => ev(e, withHero, subKind)); });
      }
      if (parts.length) { push('## ' + T.ch.story); parts.forEach(p => p()); }
    }

    if (D.eventPrompt) {
      const ep = D.eventPrompt, parts = [];
      for (const x of ep.prompts || []) if (!isEmpty(x.text)) parts.push(() => { push('### ' + esc(x.name)); push(codeBlock(x.text)); });
      const rows = (ep.map || []).filter(x => !isEmpty(x.event)).map(x => `- ${esc(x.event)}: ${esc(x.prompt)}`);
      if (rows.length) parts.push(() => { push('### ' + s.promptMap); push(rows.join('\n')); });
      if (parts.length) { push('## ' + T.ch.eventPrompt); parts.forEach(p => p()); }
    }

    if ((D.keyword || []).length) {
      push('## ' + T.ch.keyword);
      for (const k of D.keyword) {
        push('### ' + esc(k.title));
        bullets([(k.triggers || []).length ? `- ${f.kwTrigger}: ${k.triggers.map(esc).join(', ')}` : '']);
        long(f.kwDesc, k.desc);
      }
    }

    if (D.status) {
      const st = D.status, parts = [];
      const typeName = t => ({ number: f.number, text: f.text, standard: f.standard, free: f.free }[t] || t);
      const card = x => {
        push('#### ' + esc(x.name));
        const rng = (x.range || []).map(v => isEmpty(v) ? '' : String(v).trim());
        bullets([isEmpty(x.type) ? '' : `- ${f.statusType}: ${typeName(x.type)}`, isEmpty(x.unit) ? '' : `- ${f.unit}: ${esc(x.unit)}`, rng.some(Boolean) ? `- ${f.range}: ${esc(rng[0])} ~ ${esc(rng[1])}` : '']);
        long(f.rule, x.rule);
        long(f.initial, x.initial);
        const rows = (x.initials || []).filter(v => !isEmpty(v.value)).map(v => `- ${esc(v.who)}: ${esc(v.value)}`);
        if (rows.length) { push(f.initial); push(rows.join('\n')); }
      };
      if ((st.pinned || []).length) parts.push(() => { push('### ' + s.pinned); push(st.pinned.map(x => '- ' + esc(x)).join('\n')); });
      if ((st.player || []).length) parts.push(() => { push('### ' + s.playerStatus); st.player.forEach(card); });
      if ((st.char || []).length) parts.push(() => { push('### ' + s.charStatus); st.char.forEach(card); });
      if (parts.length) { push('## ' + T.ch.status); parts.forEach(p => p()); }
    }

    if ((D.protagonist || []).length) {
      push('## ' + T.ch.protagonist);
      for (const h of D.protagonist) {
        push('### ' + esc(h.name));
        bullets((h.short || []).filter(x => !isEmpty(x.value)).map(x => `- ${x.label}: ${esc(x.value)}`));
        for (const x of h.long || []) long(x.label, x.value);
      }
    }

    return out.join('\n\n') + '\n';
  }

  function safeFileName(title) {
    const trim = x => x.replace(/^[\s.]+|[\s.]+$/g, '');
    let n = trim(String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'));
    n = trim(Array.from(n).slice(0, 120).join(''));          // 120자(코드 포인트 기준)로 자른 뒤 끝의 공백·마침표를 다시 뗀다
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(n.split('.')[0])) n = '_' + n;   // Windows 예약 이름(점 앞부분 기준)
    return (n || 'episode') + '.md';
  }
  // #endregion md

  // #region dom
  class Cancelled extends Error {}
  const run = { cancelled: false };       // 실행 상태(취소 표시)
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const checkCancel = () => { if (run.cancelled) throw new Cancelled('cancelled'); };
  const pause = async () => { checkCancel(); await sleep(CONFIG.humanMin + Math.random() * (CONFIG.humanMax - CONFIG.humanMin)); checkCancel(); };
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const txt = el => (el ? (el.innerText || el.textContent || '') : '').trim();
  async function waitFor(fn, limit) {
    const end = Date.now() + (limit || CONFIG.pageWaitMs);
    while (Date.now() < end) {
      checkCancel();
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      await sleep(CONFIG.pollMs);
    }
    return null;
  }
  // 누르면 안 되는 것은 여기서 막는다(막히면 throw → 그 단계가 '읽지 못한 칸'으로 기록됨).
  //  ① 스위치·체크 박스·라디오·파일 칸은 늘 막는다.
  //  ② 버튼(button·[role=button])의 '자기 글자'에 추가·삭제·저장·발행·복사·업로드·복제 뜻의 낱말이 들어 있으면 막는다.
  //     한국어는 글자가 들어 있으면, 영어는 낱말 경계를 두고 대소문자 무시. 나머지 언어(zh-Hant·th·id·pt·es·ja)는 2단계에서 FORBIDDEN_WORDS에 넣는다.
  //  ③ 글자 검사는 `content: true`(프롤로그 탭·엔딩 칩·이벤트 노드·목록 항목처럼 글자가 '작품 내용'인 곳)에서는 건너뛴다.
  //     작품 이름에 '복사본' 같은 낱말이 들어갈 수 있기 때문이다. 이런 곳은 구조(②가 아닌 ①)로만 지킨다.
  const FORBIDDEN_WORDS = {
    ko: /추가|삭제|저장|발행|복사|업로드|복제/,
    en: /\b(add|delete|remove|save|publish|copy|duplicate|upload)\b/i,
  };
  const forbiddenText = t => Object.values(FORBIDDEN_WORDS).some(re => re.test(t));
  function clickSafe(el, content) {
    if (!el) throw new Error('누를 곳 없음');
    if (el.closest('[role=switch],[role=checkbox],[role=radio],input[type=checkbox],input[type=radio],input[type=file]')) throw new Error('누르면 안 되는 칸');
    if (!content) {
      const btn = el.closest('button,[role=button]');      // 이름을 보여 주는 p를 누를 때는 그 p가 든 가장 가까운 버튼의 글자를 본다
      if (btn && forbiddenText(txt(btn))) throw new Error('누르면 안 되는 버튼: ' + txt(btn).slice(0, 20));
    }
    el.click();
  }
  // 화면 글자로 눌러야 할 곳 찾기: 글자가 같은 요소 중 가장 안쪽 것의 눌리는 조상
  function byText(root, text, sel) {
    const els = $$(sel || 'a,button,[role=tab],[role=button],li,div,span,p,h1,h2,h3', root).filter(e => visible(e) && txt(e) === text);
    els.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
    const el = els[0];
    return el ? (el.closest('a,button,[role=tab],[role=button],li') || el) : null;
  }
  // 화면이 값을 다 채울 때까지(글자·입력 칸 값이 3번 연속 같을 때까지) 기다린다. 값이 늦게 채워지는 칸(글 편집기·선택지·키워드 설명 등)을 빈 채로 읽지 않으려는 것.
  const fingerprint = root => root ? (txt(root).length + '|' + $$('input,textarea', root).map(e => e.value).join('|')) : '';
  async function settle(rootFn, limit) {
    let last = null, same = 0;
    const end = Date.now() + (limit || 6000);
    while (Date.now() < end) {
      checkCancel();
      let cur = '';
      try { cur = fingerprint(rootFn()); } catch (e) { cur = ''; }
      if (cur === last) same++; else { same = 0; last = cur; }
      if (same >= 3) return;
      await sleep(300);
    }
  }
  // #endregion dom

  // #region nav
  // 2026-11 스튜디오 개편: 왼쪽 메뉴는 [data-testid=sidebar] 안 버튼(글자 p). 미디어는 접히는 묶음(배경 에셋·상황 에셋·비디오).
  // 메뉴·칸 이름은 사이트 화면 글자. 지금은 한국어 스튜디오만 지원한다.
  const SITE = {
    ko: {
      menu: { world: '세계관', character: '캐릭터', media: '미디어', bg: '배경 에셋', sit: '상황 에셋', video: '비디오', prologue: '프롤로그', ai: 'AI 설정', direction: '연출 설정', story: '스토리 설계', eventPrompt: '이벤트 프롬프트', keyword: '키워드북', status: '상태값', protagonist: '주인공' },
      // 스토리 설계 오른쪽 패널(연출 탭)의 칸 이름
      panel: { '트리거': 'trigger', '연출 씬': 'scene', '연출 방향': 'scene', '선택지': 'choices', '주인공 미션': 'mission', '진행 가이드': 'guide', '다음 이벤트': 'next', '활성 가능한 시점': 'activeAt' },
      // 노드·패널의 이벤트 종류 글자
      kind: { '프롤로그': 'prologue', '메인': 'main', '메인 엔딩': 'mainEnding', '서브': 'sub', '서브 엔딩': 'subEnding' },
    },
  };
  const site = () => SITE[siteLang()] || SITE.ko;

  const ROUTES = {
    world: { path: 'general', menu: 'world', ready: () => $('main textarea[name=worldPrompt]') },
    charInfo: { path: 'characters', menu: 'character', ready: () => $('[data-testid=character-editor] textarea[name=description]'), emptyOk: true },
    bg: { path: 'media-assets', type: 'background', menu: 'bg', ready: () => mediaReady('bg'), emptyOk: true },
    sit: { path: 'media-assets', type: 'situation', menu: 'sit', ready: () => mediaReady('sit'), emptyOk: true },
    video: { path: 'media-assets', type: 'video', menu: 'video', ready: () => mediaReady('video'), emptyOk: true },
    prologue: { path: 'prologue', menu: 'prologue', ready: () => $('[data-testid=prologue-editor] input[name=name]') || $('[data-testid=prologue-editor] [contenteditable=true]') },
    ai: { path: 'ai', menu: 'ai', ready: () => $('main [role=radiogroup]') },
    direction: { path: 'direction', menu: 'direction', ready: () => $('main [role=radiogroup]') },
    story: { path: 'events', menu: 'story', ready: () => $('main .react-flow__node') },
    eventPrompt: { path: 'event-prompts', menu: 'eventPrompt', ready: () => $('main .react-flow__node') && promptChips().length },
    keyword: { path: 'keywords', menu: 'keyword', ready: () => $('[data-testid=keyword-editor] input[name=keyword]'), emptyOk: true },
    status: { path: 'status', menu: 'status', ready: () => $('[data-testid=status-editor] input[name=name]'), emptyOk: true },
    protagonist: { path: 'protagonists', menu: 'protagonist', ready: () => $('[data-testid=protagonist-editor] textarea[name=introduction]'), emptyOk: true },
  };

  const siteLang = () => document.documentElement.lang || 'ko';
  const where = () => ({ p: (location.pathname.split('/settings/')[1] || '').split('/')[0], t: new URLSearchParams(location.search).get('type') });
  const pageHead = () => $$('main h3').find(visible);
  const sidebar = () => $('[data-testid=sidebar]');
  // 메뉴 버튼: 첫 p 글자가 메뉴 이름과 같은 버튼
  const sideButtons = () => $$('button', sidebar()).filter(visible);
  const menuLabel = b => txt($('p', b));
  function findMenu(key) {
    const name = site().menu[ROUTES[key] ? ROUTES[key].menu : key] || site().menu[key];
    return sideButtons().find(b => menuLabel(b) === name) || null;
  }
  async function menuButton(key) {
    let b = findMenu(key);
    if (!b) {                                   // 묶음(미디어 등)이 접혀 있으면 펼친다(화면 이동 없음). 작품 고르기 단추(제목 글자 p.body2-2)는 건드리지 않는다
      for (const t of sideButtons().filter(x => x.getAttribute('aria-expanded') === 'false' && $('p.typography-body2-3', x))) {
        await pause(); clickSafe(t);
        if (await waitFor(() => findMenu(key), 2000)) break;
      }
      b = findMenu(key);
    }
    return b;
  }
  // 미디어 화면: 카드 수가 왼쪽 메뉴 숫자와 같아지면 준비된 것
  const mediaCards = () => $$('main div.flex-col.cursor-pointer.rounded-md[role=button]').filter(c => $('p', c));
  function mediaReady(key) {
    const b = findMenu(key);
    const want = b ? Number((txt($('p.typography-body3-4', b)).match(/\d+/) || [])[0]) : NaN;
    const n = mediaCards().length;
    if (!n) return null;
    return Number.isNaN(want) || n === want ? true : null;
  }

  // 주소의 경로(와 ?type=)가 맞아질 때까지 왼쪽 메뉴를 사람처럼 눌러 이동한다.
  async function goTo(key) {
    const r = ROUTES[key];
    const onPage = () => where().p === r.path && (!r.type || where().t === r.type);
    if (!onPage()) {
      const b = await menuButton(key);
      if (!b) throw new Error('메뉴를 못 찾음: ' + key);
      await pause(); clickSafe(b);
      if (!await waitFor(onPage)) throw new Error('화면이 바뀌지 않음: ' + key);
    }
    const t0 = Date.now();
    const ok = await waitFor(() => r.ready() || (r.emptyOk && pageHead() && Date.now() - t0 > 4000 ? 'empty' : null));
    if (!ok) throw new Error('화면이 준비되지 않음: ' + key);
    await settle(() => $('main'));
  }
  const routeKeyOfUrl = () => {
    const w = where();
    return Object.keys(ROUTES).find(k => ROUTES[k].path === w.p && (!ROUTES[k].type || ROUTES[k].type === w.t)) || null;
  };
  // #endregion nav

  // #region readers
  // 장마다 읽기 함수 하나. 반환값은 순수한 자료이고 md 글자는 만들지 않는다. 화면에서 읽기만 한다.
  const X = { T: null, fails: [] };       // 실행 중 공유: 출력 언어 문구, 읽지 못한 칸 목록
  const val = el => (el ? el.value : '');
  const norm = s => String(s == null ? '' : s).trim();
  const addFail = path => X.fails.push(path.join(' > '));
  // 한 칸이 실패해도 나머지는 계속 읽는다(취소는 그대로 위로 던진다).
  async function safe(path, fn, fallback) {
    try { return await fn(); } catch (e) { if (e instanceof Cancelled) throw e; addFail(path); return fallback; }
  }
  // 한 화면에 카드가 여러 장 있을 때: el 에서 위로 올라가며, 바로 위가 같은 종류(sel)를 2개 이상 품기 직전까지가 그 카드
  function cardOf(el, sel, root) {
    let a = el;
    while (a.parentElement && a.parentElement !== root && a.parentElement.querySelectorAll(sel).length < 2) a = a.parentElement;
    return a;
  }
  const ownText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();

  // 세계관 (기본 프롬프트)
  async function readWorld() {
    await goTo('world');
    return { basePrompt: val($('main textarea[name=worldPrompt]')) };
  }

  // 캐릭터: 오른쪽 편집 칸에 캐릭터 전부가 차례로 그려져 있다(이름 h3 · 프로필 · 이미지 표 · 캐릭터 소개)
  async function readCharacters(opt) {
    await goTo('charInfo');
    const ed = $('[data-testid=character-editor]');
    const out = { info: [], emotions: [], situations: [] };
    if (!ed) return out;
    const cards = $$('textarea[name=description]', ed).map(ta => cardOf(ta, 'textarea[name=description]', ed));
    if (opt.charInfo) out.info = cards.map(card => {
      const h = $('h3', card), n = $('input[name=name]', card);
      return {
        name: h ? txt(h) : val(n),
        text: val($('textarea[name=description]', card)),
        intro: val($('textarea:not([name])', card)),
        // 이미지 위 단추 3개(등장 시점·등장 인원·이미지 방식)에 지금 고른 값이 적혀 있다
        appear: $$('button[aria-expanded] p.typography-body3-4', card).map(txt).filter(Boolean),
      };
    });
    if (opt.charImage && cards[0]) {
      // 이미지 표 머리: 열 = 감정, 줄 = 상황. 화면 위 '감정 N/20 · 상황 M/20' 의 N 으로 나눈다
      const heads = $$('button[aria-expanded] > p.typography-body3-3:not(.text-text-ui-tertiary)', cards[0]).map(txt).filter(Boolean);   // 흐린 글자 = '감정 추가' 단추
      const counts = $$('main button[aria-expanded] span.typography-body3-4').map(s => Number((txt(s).match(/\d+/) || [])[0])).filter(n => !Number.isNaN(n));
      const e = counts.length ? counts[0] : heads.length;
      out.emotions = heads.slice(0, e);
      out.situations = heads.slice(e);
    }
    return out;
  }

  // 미디어 (이름만)
  async function readMedia(key) {
    await goTo(key);
    return mediaCards().map(c => txt($(':scope > p', c) || $('p', c)));   // 소리·음악 카드는 안쪽에 재생 시간 p 가 따로 있다
  }

  // 글 편집기 → 원문. 이름·미디어 '칩'은 글자 그대로가 원문이다({media::…}·이름_감정::·{user})
  const textOfEditor = el => el ? [...el.children].map(p => p.textContent).join('\n') : '';
  // 꾸밈 글(플레이 가이드) → md: 굵게 ** · 기울임 * · 목록 - / 1. · 구분선 ---
  function mdOfRich(el) {
    if (!el) return '';
    const inline = n => {
      if (n.nodeType === 3) return n.textContent;
      if (n.nodeType !== 1) return '';
      const t = [...n.childNodes].map(inline).join(''), tag = n.tagName;
      if (tag === 'BR') return '\n';
      if ((tag === 'STRONG' || tag === 'B') && t.trim()) return '**' + t + '**';
      if ((tag === 'EM' || tag === 'I') && t.trim()) return '*' + t + '*';
      return t;
    };
    const blocks = [];
    for (const c of el.children) {
      const tag = c.tagName;
      if (tag === 'UL' || tag === 'OL') {
        const start = Number(c.getAttribute('start') || 1);
        blocks.push($$(':scope > li', c).map((li, i) => (tag === 'OL' ? (start + i) + '. ' : '- ') + inline(li)).join('\n'));
      } else if (tag === 'HR') blocks.push('---');
      else blocks.push(inline(c));
    }
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // 프롤로그: 왼쪽 목록에서 하나씩 골라 오른쪽 편집 칸을 읽는다
  const prologueItems = () => $$('[data-testid=prologue-list] button').filter(b => visible(b) && $('p.typography-body2-3', b));
  function readPrologueNow(isDefault, listName) {
    const ed = $('[data-testid=prologue-editor]');
    const nameInput = $('input[name=name]', ed);
    const scenes = $$('[contenteditable=true]', ed).filter(e => e.getAttribute('role') !== 'textbox' && !e.parentElement.closest('[contenteditable=true]'));
    return {
      title: nameInput ? val(nameInput) : (listName || X.T.ch.prologue),   // 하나뿐이면 제목 칸이 없어 목록 이름을 쓴다
      isDefault,
      desc: val($('textarea[name=description]', ed)),
      scene: textOfEditor(scenes[0]),
      secondScene: textOfEditor(scenes[1]),
      heroes: $$('[role=checkbox][aria-checked=true]', ed).map(c => c.getAttribute('aria-label') || ''),
      choices: [0, 1, 2].map(i => val($(`[name=choice_${i}]`, ed))),
      mission: val($('[name=mission]', ed)),
      guide: val($('textarea[name=storyGuide]', ed)),
      playGuide: mdOfRich($('[role=textbox][contenteditable=true]', ed)),
    };
  }
  async function readPrologue() {
    const T = X.T;
    await goTo('prologue');
    const n = prologueItems().length, out = [];
    const nameOf = b => txt($('p.typography-body2-3', b));
    const isDef = b => !!$('span.typography-text-3', b);     // '대표' 표시
    if (!n) { out.push(readPrologueNow(false, '')); return out; }
    const first = nameOf(prologueItems()[0]);
    for (let i = 0; i < n; i++) {
      const it = prologueItems()[i], name = nameOf(it), def = isDef(it);
      const one = await safe([T.ch.prologue, name], async () => {
        const inp = () => $('[data-testid=prologue-editor] input[name=name]');
        const cur = () => norm(val(inp()));
        if (n > 1 && cur() !== norm(name)) {
          await pause(); clickSafe($('p.typography-body2-3', it), true);
          await waitFor(() => cur() === norm(name), 5000);
        }
        await settle(() => $('[data-testid=prologue-editor]'));
        return readPrologueNow(def, name);
      }, null);
      if (one) out.push(one);
    }
    const back = prologueItems().find(b => nameOf(b) === first);
    if (n > 1 && back) { await pause(); clickSafe($('p.typography-body2-3', back), true); }
    return out;
  }

  // 에피소드 설정 (AI 설정 · 연출 설정): 고른 단추와 스위치만 적는다
  function readOptionsNow() {
    const T = X.T, out = [];
    for (const g of $$('main [role=radiogroup]')) {
      const c = $$('[role=radio]', g).find(r => r.getAttribute('aria-checked') === 'true');
      if (!c) continue;
      const nm = $('p.typography-body2-2', c);
      const model = nm && $('p.typography-body3-4', nm.parentElement);   // AI 모델 이름(있을 때만)
      out.push({ label: g.getAttribute('aria-label') || '', value: txt(nm) + (model && txt(model) ? ` (${txt(model)})` : '') });
    }
    for (const s of $$('main [role=switch]')) {
      const label = s.getAttribute('aria-label') || txt(s.previousElementSibling);
      out.push({ label, value: s.getAttribute('aria-checked') === 'true' ? T.f.on : T.f.off });
    }
    return out;
  }
  async function readSettings(opt) {
    const T = X.T, out = { ai: [], direction: [] };
    for (const k of ['ai', 'direction']) {
      if (!opt[k]) continue;
      await safe([T.ch.settings, T.sub[k]], async () => { await goTo(k); out[k] = readOptionsNow(); });
    }
    return out;
  }

  // 스토리 설계
  const nodeEls = () => $$('main .react-flow__node');
  const nodeName = el => txt($('span.typography-body3-2', el));
  const nodeKind = el => { const l = $('span.typography-body3-4', el); return l ? (site().kind[txt(l)] || 'other') : 'main'; };
  const subButtonOf = el => $$('button.rounded-full', el).find(b => /\d/.test(txt(b)));
  const popoverOf = el => $('div.flex-col.absolute.rounded-lg', el);
  const popItems = pop => $$(':scope > button.rounded-md', pop);
  // 오른쪽 패널: 연출·미디어·캐릭터·세계관 탭 위에 이벤트 이름 칸
  const tabpanel = () => $$('[role=tabpanel]').find(visible);
  function panelRoot() {
    const tl = $$('[role=tablist]').find(visible);
    let a = tl;
    while (a && !$$('input', a).some(i => !tabpanel() || !tabpanel().contains(i))) a = a.parentElement;
    return a;
  }
  const panelNameInput = () => { const r = panelRoot(); return r && $$('input', r).find(i => !tabpanel() || !tabpanel().contains(i)); };
  const panelName = () => norm(val(panelNameInput()));
  // 이름 칸 옆의 종류 글자(메인·서브·서브 엔딩 …): 이름 칸에서 위로 몇 단계 올라가며 찾는다
  const panelKind = () => {
    let a = panelNameInput();
    for (let i = 0; a && i < 4; i++, a = a.parentElement) {
      const hit = $$('span', a).map(txt).find(t => site().kind[t]);
      if (hit) return site().kind[hit];
    }
    return '';
  };
  // 패널 안을 위에서부터 훑어, 칸 이름(글자) 다음에 나오는 입력칸·편집기·단추를 그 칸에 모은다. '다음 이벤트' 카드 안은 건너뛴다
  function panelNow() {
    const tp = tabpanel(), labels = site().panel;
    const F = {};
    let cur = null;
    const FIELD = 'input:not([type=file]),textarea,[role=radio],[role=checkbox]';
    const visit = el => {
      for (const c of el.children) {
        const own = ownText(c);
        if (own && labels[own] && !(cur === 'next' && labels[own] !== 'activeAt')) cur = labels[own];
        else if (cur && cur !== 'next') {
          if (c.getAttribute('contenteditable') === 'true') { (F[cur] = F[cur] || []).push(c); continue; }   // 편집기 안은 내려가지 않는다
          if (c.matches(FIELD)) (F[cur] = F[cur] || []).push(c);
        }
        visit(c);
      }
    };
    if (tp) visit(tp);
    const first = (k, sel) => (F[k] || []).find(e => e.matches(sel));
    const radios = (F.scene || []).filter(e => e.matches('[role=radio]'));
    const e = {
      name: panelName(),
      kind: panelKind(),
      manual: radios.length === 2 && radios[1].getAttribute('aria-checked') === 'true',
      trigger: val(first('trigger', 'input,textarea')),
      scene: textOfEditor(first('scene', '[contenteditable=true]')),
      choices: (F.choices || []).filter(x => x.matches('input')).map(val),
      mission: val(first('mission', 'input,textarea')),
      guide: (() => { const g = first('guide', '[contenteditable=true],textarea'); return g ? (g.matches('textarea') ? val(g) : textOfEditor(g)) : ''; })(),
    };
    const boxes = (F.activeAt || []).filter(x => x.matches('[role=checkbox]'));
    if (boxes.length) {
      e.activeAt = boxes[0].getAttribute('aria-checked') === 'true' ? 'all'
        : boxes.slice(1).filter(c => c.getAttribute('aria-checked') === 'true').map(c => txt($('span.typography-body3-2', c.parentElement) || $('span', c.parentElement)) || txt(c.parentElement));
    }
    return e;
  }
  async function openPanelAndRead(clickTarget, name) {
    await pause(); clickSafe(clickTarget, true);
    if (!await waitFor(() => panelName() === norm(name), 6000)) throw new Error('패널이 열리지 않음');
    await settle(() => tabpanel());
    return panelNow();
  }
  async function closePopovers() {
    for (const pop of $$('main .react-flow__node div.flex-col.absolute.rounded-lg').filter(visible)) {
      const x = $('button[aria-label]', pop);
      if (x) { await pause(); clickSafe(x); }
    }
  }
  async function readStory(opt) {
    const T = X.T, out = { main: [], mainEnding: [], sub: [], subEnding: [] };
    await goTo('story');
    const nodes = nodeEls().map(el => ({ id: el.getAttribute('data-id'), kind: nodeKind(el), name: nodeName(el) }));
    const nodeById = id => $(`main .react-flow__node[data-id="${id}"]`);
    const nameById = Object.fromEntries(nodes.map(n => [n.id, n.name]));
    const edges = $$('main .react-flow__edge').map(g => (g.getAttribute('aria-label') || '').match(/^Edge from (\S+) to (\S+)$/)).filter(Boolean).map(m => ({ from: m[1], to: m[2] }));
    for (const key of ['main', 'mainEnding']) {
      if (!opt[key]) continue;
      for (const nd of nodes.filter(n => n.kind === key)) {
        const e = await safe([T.ch.story, T.sub[key], nd.name], () => openPanelAndRead($('[role=button]', nodeById(nd.id)), nd.name), null);
        if (e) { e.prev = edges.filter(x => x.to === nd.id).map(x => nameById[x.from]).filter(Boolean); out[key].push(e); }
      }
    }
    if (opt.sub || opt.subEnding) {
      // 서브 이벤트·서브 엔딩은 노드의 '서브 N' 단추를 누르면 나오는 목록에 있다. 이름마다 처음 나온 노드에서 한 번만 연다
      const where = new Map();
      for (const nd of nodes) {
        const el = nodeById(nd.id), b = el && subButtonOf(el);
        if (!b) continue;
        await safe([T.ch.story, nd.name], async () => {
          if (!popoverOf(el)) { await pause(); clickSafe(b); await waitFor(() => popoverOf(nodeById(nd.id)), 3000); }
          const pop = popoverOf(nodeById(nd.id));
          if (pop) for (const it of popItems(pop)) { const nm = txt(it); if (nm && !where.has(nm)) where.set(nm, nd.id); }
          await closePopovers();
        });
      }
      for (const [nm, id] of where) {
        const e = await safe([T.ch.story, T.sub.sub, nm], async () => {
          let el = nodeById(id);
          if (!popoverOf(el)) { await pause(); clickSafe(subButtonOf(el)); await waitFor(() => popoverOf(nodeById(id)), 3000); }
          const it = popItems(popoverOf(nodeById(id))).find(x => txt(x) === nm);
          if (!it) throw new Error('서브 목록에 없음');
          const r = await openPanelAndRead($('span.typography-body3-3', it) || it, nm);
          await closePopovers();
          return r;
        }, null);
        if (!e) continue;
        const key = e.kind === 'subEnding' ? 'subEnding' : 'sub';
        if (opt[key]) out[key].push(e);
      }
    }
    return out;
  }

  // 이벤트 프롬프트: '사용할 프롬프트' 단추를 하나씩 눌러 글을 읽고, 지도 노드 아래 적힌 프롬프트 이름을 모은다
  function promptChips() {
    return $$('main button').filter(b => visible(b) && !b.closest('.react-flow') && !b.hasAttribute('aria-expanded') && !b.hasAttribute('aria-label') && b.querySelectorAll('p').length === 1 && $('p.typography-body3-2', b));
  }
  const promptArea = () => $$('main textarea').find(t => visible(t) && !t.closest('.react-flow'));
  async function readEventPrompts() {
    const T = X.T, out = { prompts: [], map: [] };
    await goTo('eventPrompt');
    out.map = nodeEls().map(el => {
      const names = $$('p', el).filter(p => !p.closest('button'));
      const pick = $('button[aria-expanded] p', el);
      return { event: txt(names[0]), prompt: txt(pick) };
    });
    const chips = promptChips(), n = chips.length;
    for (let i = 1; i < n; i++) {                  // 0번 = 기본 프롬프트(세계관과 같은 글)
      const name = txt(promptChips()[i]);
      const one = await safe([T.ch.eventPrompt, name], async () => {
        const before = val(promptArea());
        await pause(); clickSafe($('p', promptChips()[i]), true);
        await waitFor(() => val(promptArea()) !== before, 4000);
        await settle(() => promptArea() && promptArea().parentElement);
        return { name, text: val(promptArea()) };
      }, null);
      if (one) out.prompts.push(one);
    }
    if (n > 1) { await pause(); clickSafe($('p', promptChips()[0]), true); }
    return out;
  }

  // 키워드북: 오른쪽에 키워드 카드가 전부 그려져 있다
  async function readKeywords() {
    await goTo('keyword');
    const ed = $('[data-testid=keyword-editor]');
    if (!ed) return [];
    return $$('input[name=keyword]', ed).map(inp => {
      const card = cardOf(inp, 'input[name=keyword]', ed);
      return {
        title: inp.value,
        triggers: $$('button.rounded-full', card).map(b => b.previousElementSibling).filter(p => p && p.tagName === 'P').map(txt),
        desc: val($('textarea[name=description]', card)),
      };
    });
  }

  // 상태값: 주인공 상태·캐릭터 상태 카드가 한 화면에 전부 있다. 왼쪽 목록의 묶음(주인공·캐릭터)으로 나눈다
  function statusRowOf(inp, card) {
    let a = inp.parentElement;
    while (a && a !== card && !a.querySelector('img.rounded-full')) a = a.parentElement;
    return a && a !== card ? a : null;
  }
  function statusCardNow(card, withInitials) {
    const radios = $$('[role=radio]', card);
    const idx = radios.findIndex(r => r.getAttribute('aria-checked') === 'true');
    const isTime = !!$('input[name=initialValue]', card);
    const x = { name: val($('input[name=name]', card)), type: isTime ? ['standard', 'free'][idx] : ['number', 'text'][idx], rule: val($('textarea[name=condition]', card)) };
    const loose = $$('input:not([name]):not([type=file]):not([type=checkbox])', card);
    if (x.type === 'number') {
      x.unit = val($('input[name=unit]', card));
      x.range = loose.filter(i => !statusRowOf(i, card)).slice(0, 2).map(i => i.value);   // 범위: 최소·최대
    }
    if (!withInitials) x.initial = val($('input[name=initialValue]', card) || $('textarea:not([name])', card));
    else x.initials = loose.map(inp => ({ inp, row: statusRowOf(inp, card) })).filter(r => r.row).map(r => ({ who: txt($('p', r.row)), value: r.inp.value }));
    return x;
  }
  async function readStatus(opt) {
    const out = { pinned: [], player: [], char: [] };
    await goTo('status');
    if (opt.pinned) {
      out.pinned = $$('main div.cursor-grab[role=button]').map(h => $('p.typography-body3-3', h.parentElement)).filter(Boolean).map(txt);   // 끌기 손잡이 옆 묶음에 이름
    }
    // 목록: 묶음 머리(p.body3-3) 다음에 이름(p.body2-3)들
    const groups = [];
    const list = $('[data-testid=status-list]');
    if (list) for (const p of $$('p', list)) {
      if (p.matches('.typography-body3-3')) groups.push([]);
      else if (p.matches('.typography-body2-3') && groups.length) groups[groups.length - 1].push(txt(p));
    }
    const ed = $('[data-testid=status-editor]');
    const cards = ed ? $$('input[name=name]', ed).map(i => cardOf(i, 'input[name=name]', ed)) : [];
    const P = groups[0] || [], C = groups[1] || [];
    cards.forEach((c, i) => {
      const nm = val($('input[name=name]', c));
      // 이름으로 묶음을 정하고, 두 묶음에 같은 이름이 있으면 순서(주인공 상태 먼저)로 정한다
      const isChar = C.includes(nm) && !P.includes(nm) ? true : P.includes(nm) && !C.includes(nm) ? false : i >= P.length;
      if (isChar) { if (opt.charStatus) out.char.push(statusCardNow(c, true)); }
      else if (opt.playerStatus) out.player.push(statusCardNow(c, false));
    });
    return out;
  }

  // 주인공: 오른쪽 편집 칸에 주인공 카드가 전부 차례로 그려져 있다(카드 이름 h3 · 이름 방식 · 성별 · 소개 · 특징)
  async function readProtagonists() {
    const f = X.T.f;
    await goTo('protagonist');
    const ed = $('[data-testid=protagonist-editor]');
    if (!ed) return [];
    return $$('textarea[name=introduction]', ed).map(ta => {
      const card = cardOf(ta, 'textarea[name=introduction]', ed);
      const groups = $$('[role=group]', card);
      const pressed = g => g ? $$('[role=radio]', g).findIndex(r => r.getAttribute('aria-checked') === 'true') : -1;
      const direct = pressed(groups[0]) === 1;
      const gi = pressed(groups[1]);
      return {
        name: txt($('h3', card)),
        short: [
          { label: f.heroName, value: direct ? val($('input[name=name]', card)) : f.useUserName },
          { label: f.gender, value: gi < 0 ? '' : [f.male, f.female, f.noGender][gi] },
        ],
        long: [{ label: f.heroIntro, value: val(ta) }, { label: f.heroTraits, value: val($('textarea[name=description]', card)) }],
      };
    });
  }
  // #endregion readers

  // #region ui
  // 버튼·설정 창·진행 막. Shadow DOM 안에 그려 사이트 스타일과 섞이지 않게 한다.
  const UI_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif; }
    .fab { position: fixed; right: 20px; bottom: 20px; display: flex; gap: 8px; z-index: 2147483646; }
    .fab button { border: 0; border-radius: 999px; padding: 10px 16px; font-size: 14px; cursor: pointer; background: #2b2d33; color: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.45); }
    .fab button.main { background: #5b6cff; font-weight: 600; }
    .fab button:hover { filter: brightness(1.15); }
    .veil { position: fixed; inset: 0; background: rgba(8,8,12,.72); z-index: 2147483647; display: none; align-items: center; justify-content: center; flex-direction: column; gap: 14px; color: #fff; font-size: 16px; }
    .veil.on { display: flex; }
    .veil button, .dlg button { border: 0; border-radius: 8px; padding: 8px 18px; font-size: 14px; cursor: pointer; background: #3a3d46; color: #fff; }
    .veil button.primary, .dlg button.primary { background: #5b6cff; }
    .dlg-wrap { position: fixed; inset: 0; background: rgba(8,8,12,.6); z-index: 2147483647; display: none; align-items: center; justify-content: center; }
    .dlg-wrap.on { display: flex; }
    .dlg { background: #1d1f25; color: #eee; border-radius: 12px; padding: 20px 24px; width: 380px; max-height: 80vh; overflow: auto; font-size: 14px; box-shadow: 0 8px 40px rgba(0,0,0,.6); }
    .dlg h2 { margin: 0 0 14px; font-size: 16px; }
    .dlg label { display: flex; align-items: center; gap: 8px; padding: 4px 0; cursor: pointer; }
    .dlg .row { display: flex; align-items: center; justify-content: space-between; }
    .dlg .sub { margin-left: 26px; }
    .dlg .twist { background: none; padding: 2px 8px; color: #9aa; }
    .dlg select { background: #2b2d33; color: #fff; border: 1px solid #444; border-radius: 6px; padding: 4px 8px; }
    .dlg .btns { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .toast { position: fixed; right: 20px; bottom: 76px; max-width: 420px; background: #1d1f25; color: #fff; border-radius: 10px; padding: 12px 16px; font-size: 14px; z-index: 2147483647; display: none; box-shadow: 0 4px 20px rgba(0,0,0,.5); white-space: pre-wrap; }
    .toast.on { display: block; }
  `;
  const LANG_NAMES = { ko: '한국어', 'zh-Hant': '繁體中文', th: 'ไทย', id: 'Bahasa Indonesia', pt: 'Português', en: 'English', es: 'Español', ja: '日本語' };

  function createUi(handlers) {
    const host = document.createElement('div');
    host.id = 'frontia-episode-extractor';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${UI_CSS}</style>
      <div class="fab" hidden><button class="main" data-a="extract"></button><button data-a="settings">⚙</button></div>
      <div class="veil"><div class="msg"></div><button class="primary" data-a="cancel"></button></div>
      <div class="dlg-wrap"><div class="dlg"></div></div>
      <div class="toast"></div>`;
    document.documentElement.appendChild(host);
    const q = s => root.querySelector(s);
    const fab = q('.fab'), veil = q('.veil'), wrap = q('.dlg-wrap'), dlg = q('.dlg'), toastEl = q('.toast');
    root.addEventListener('click', ev => {
      const a = ev.target.closest && ev.target.closest('[data-a]');
      if (a && handlers[a.dataset.a]) handlers[a.dataset.a](ev);
    });
    let toastTimer = null;
    return {
      setTexts(T) { q('[data-a=extract]').textContent = '⬇ ' + T.ui.extract; q('[data-a=cancel]').textContent = T.ui.cancel; q('[data-a=settings]').title = T.ui.settings; },
      showFab(on) { fab.hidden = !on; fab.style.display = on ? 'flex' : 'none'; },
      progress(text, on) { q('.msg').textContent = text || ''; veil.classList.toggle('on', !!on); },
      toast(text, ms) {
        toastEl.textContent = text; toastEl.classList.add('on'); clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms || 8000);
      },
      // 설정 창. state = { lang, sections: { 장: { on, items: { 세부: bool } } } }
      openSettings(state, T, onSave) {
        const langs = Object.keys(I18N);
        const html = [`<h2>${T.ui.title}</h2>`,
          `<div class="row"><span>${T.ui.lang}</span><select data-k="lang">${langs.map(l => `<option value="${l}"${l === state.lang ? ' selected' : ''}>${LANG_NAMES[l] || l}</option>`).join('')}</select></div>`,
          `<p style="margin:14px 0 6px;color:#9aa">${T.ui.include}</p>`];
        for (const [ch, subs] of CONFIG.sections) {
          const s = state.sections[ch];
          html.push(`<div class="row"><label><input type="checkbox" data-ch="${ch}"${s.on ? ' checked' : ''}> ${T.ch[ch]}</label>${subs.length ? `<button class="twist" data-twist="${ch}" title="${T.ui.details}">▸</button>` : ''}</div>`);
          if (subs.length) html.push(`<div class="sub" data-sub="${ch}" hidden>${subs.map(k => `<label><input type="checkbox" data-ch="${ch}" data-it="${k}"${s.items[k] ? ' checked' : ''}> ${T.sub[k]}</label>`).join('')}</div>`);
        }
        html.push(`<div class="btns"><button class="primary" data-s="save">${T.ui.save}</button><button data-s="close">${T.ui.close}</button></div>`);
        dlg.innerHTML = html.join('');
        wrap.classList.add('on');
        dlg.onclick = ev => {
          const t = ev.target;
          if (t.dataset.twist) { const box = dlg.querySelector(`[data-sub="${t.dataset.twist}"]`); box.hidden = !box.hidden; t.textContent = box.hidden ? '▸' : '▾'; }
          else if (t.dataset.s === 'close') wrap.classList.remove('on');
          else if (t.dataset.s === 'save') {
            const next = { lang: dlg.querySelector('[data-k=lang]').value, sections: {} };
            for (const [ch, subs] of CONFIG.sections) {
              const items = {};
              for (const k of subs) items[k] = dlg.querySelector(`[data-ch="${ch}"][data-it="${k}"]`).checked;
              next.sections[ch] = { on: dlg.querySelector(`input[data-ch="${ch}"]:not([data-it])`).checked, items };
            }
            wrap.classList.remove('on'); onSave(next);
          }
        };
      },
    };
  }
  // #endregion ui

  // #region main
  const gmGet = (k, d) => { try { return typeof GM_getValue === 'function' ? GM_getValue(k, d) : d; } catch (e) { return d; } };
  const gmSet = (k, v) => { try { if (typeof GM_setValue === 'function') GM_setValue(k, v); } catch (e) { /* 저장 못 해도 계속 */ } };

  const SETTINGS_PATH = /^\/studio\/episodes\/[0-9a-f]{24}\/settings\//;
  const episodeId = () => (location.pathname.match(/^\/studio\/episodes\/([0-9a-f]{24})\//) || [])[1] || null;
  const langKey = () => { const l = gmGet('lang', null) || document.documentElement.lang || 'ko'; return I18N[l] ? l : 'ko'; };
  const texts = () => {                      // 출력 언어 문구. 비어 있는 키는 ko로 대신한다.
    const l = I18N[langKey()], ko = I18N.ko, out = {};
    for (const g of Object.keys(ko)) out[g] = Object.assign({}, ko[g], l[g] || {});
    return out;
  };
  function loadSettings() {
    const saved = gmGet('sections', null) || {};
    const sections = {};
    for (const [ch, subs] of CONFIG.sections) {
      const s = saved[ch] || {};
      const items = {};
      for (const k of subs) items[k] = !s.items || s.items[k] !== false;
      sections[ch] = { on: s.on !== false, items };
    }
    return { lang: langKey(), sections };
  }
  const chapterOn = (cfg, ch) => cfg.sections[ch].on && (CONFIG.sections.find(c => c[0] === ch)[1].length === 0 || Object.values(cfg.sections[ch].items).some(Boolean));

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  let ui = null, running = false, lastEpisode = null;

  // 실행 중에는 키보드·붙여넣기를 막아 사용자가 칸에 글을 넣어 작품이 고쳐지는 일(사이트는 자동 저장)을 막는다. Esc는 취소.
  const KEY_EVENTS = ['keydown', 'keypress', 'keyup', 'paste', 'beforeinput'];
  const keyBlocker = e => {
    if (e.type === 'keydown' && e.key === 'Escape') run.cancelled = true;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
  };
  const blockKeys = on => KEY_EVENTS.forEach(t => on ? window.addEventListener(t, keyBlocker, true) : window.removeEventListener(t, keyBlocker, true));

  async function extract() {
    if (running || !episodeId()) return;
    running = true; run.cancelled = false; X.fails = [];
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { /* 무시 */ }
    blockKeys(true);
    try { await extractInner(); } finally { blockKeys(false); running = false; ui.progress('', false); }
  }
  async function extractInner() {
    const cfg = loadSettings(), T = texts(); X.T = T;
    const startKey = routeKeyOfUrl();
    const steps = CONFIG.sections.filter(([ch]) => chapterOn(cfg, ch));
    const D = { title: txt($('[data-testid=sidebar] p.typography-body2-2')) };
    let cancelled = false;
    try {
      for (let i = 0; i < steps.length; i++) {
        const [ch] = steps[i], o = cfg.sections[ch].items;
        ui.progress(T.ui.reading.replace('{name}', T.ch[ch]).replace('{i}', i + 1).replace('{n}', steps.length), true);
        await safe([T.ch[ch]], async () => {
          if (ch === 'world') D.world = await readWorld();
          else if (ch === 'character') D.character = await readCharacters(o);
          else if (ch === 'media') {
            D.media = { bg: [], sit: [], video: [] };
            for (const k of ['bg', 'sit', 'video']) if (o[k]) D.media[k] = await safe([T.ch.media, T.sub[k]], () => readMedia(k), []);
          } else if (ch === 'prologue') D.prologue = await readPrologue();
          else if (ch === 'settings') D.settings = await readSettings(o);
          else if (ch === 'story') D.story = await readStory(o);
          else if (ch === 'eventPrompt') D.eventPrompt = await readEventPrompts();
          else if (ch === 'keyword') D.keyword = await readKeywords();
          else if (ch === 'status') D.status = await readStatus(o);
          else if (ch === 'protagonist') D.protagonist = await readProtagonists();
        });
      }
    } catch (e) {
      if (e instanceof Cancelled) cancelled = true; else { addFail([String(e && e.message || e)]); }
    }
    try {                                      // 처음 보던 화면으로 돌아간다(취소해도)
      ui.progress('…', true);
      const was = run.cancelled; run.cancelled = false;
      if (startKey && routeKeyOfUrl() !== startKey) await goTo(startKey);
      run.cancelled = was;
    } catch (e) { /* 돌아가지 못해도 결과는 낸다 */ }
    ui.progress('', false);
    if (cancelled) { ui.toast(T.ui.cancelled); return; }
    download(safeFileName(D.title), buildMd(D, T));
    ui.toast(X.fails.length ? T.ui.failed.replace('{list}', X.fails.join(', ')) : T.ui.done);
  }

  function openSettings() {
    ui.openSettings(loadSettings(), texts(), next => {
      gmSet('lang', next.lang); gmSet('sections', next.sections);
      ui.setTexts(texts());
    });
  }

  function start() {
    if (window.__frontiaEpisodeExtractor) return;
    window.__frontiaEpisodeExtractor = true;
    ui = createUi({
      extract: () => { extract(); },
      settings: openSettings,
      cancel: () => { run.cancelled = true; },
    });
    ui.setTexts(texts());
    try { if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(texts().ui.settings, openSettings); } catch (e) { /* 메뉴 등록은 선택 */ }
    // 사이트가 한 페이지 안에서 화면을 바꾸므로 주소를 500ms마다 확인한다.
    setInterval(() => {
      const id = episodeId();
      if (id !== lastEpisode) { lastEpisode = id; run.cancelled = false; }
      ui.showFab(SETTINGS_PATH.test(location.pathname));
    }, CONFIG.urlWatchMs);
  }
  start();
  // #endregion main
})();
