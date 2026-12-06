/**
 * 방문자 늘리기 전략 — 통계 숫자로 "이번 주 할 일"을 만든다.
 *
 * 화면과 떨어진 순수 계산이라 따로 시험할 수 있다. 규칙마다 근거 숫자가
 * 모자라면(기간이 짧거나 유입 기록이 적으면) 그 규칙은 내지 않는다 —
 * 근거 없이 그럴듯한 말만 하는 전략은 만들지 않는다. 예상 효과도 숫자로
 * 약속하지 않고 무엇이 좋아지는지만 적는다.
 *
 * id 는 바뀌지 않아야 한다 — 이번 주 체크 상태가 id 로 저장된다.
 */

export type Daily = { day: string; views: number; visitors: number };
export type Row = { key: string; n: number };
export type Breakdown = { since: string | null; sources: Row[]; pages: Row[]; devices: Row[] };

export type StrategyTag = 'warn' | 'chance' | 'good' | 'info';
export type Strategy = {
  id: string;
  tag: StrategyTag;
  title: string;
  body: string;
  /** 어떤 숫자를 보고 낸 전략인지. */
  why: string;
  action?: { label: string; href: string; external?: boolean };
  /** 무엇이 좋아지는지(숫자 약속 없이). */
  effect?: string;
  /** 높을수록 위. */
  score: number;
};

export const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

export const SOURCE_LABEL: Record<string, string> = {
  naver_search: '네이버 검색',
  naver_blog: '네이버 블로그',
  naver_etc: '네이버 (지도·카페 등)',
  google: '구글',
  daum: '다음',
  kakao: '카카오톡',
  sns: 'SNS',
  direct: '직접 입력·즐겨찾기',
  etc: '다른 사이트',
};

export const DEVICE_LABEL: Record<string, string> = {
  mobile: '휴대폰',
  tablet: '태블릿·펼친 폴더블',
  pc: 'PC',
};

const PAGE_LABEL: Record<string, string> = {
  '': '홈',
  products: '제품 목록',
  'fr-workwear': '방염작업복 안내',
  guide: '방염복 선택 가이드',
  'guide/electric': '전기 방염복',
  contact: '문의',
  about: '회사소개',
  'about/capabilities': '회사소개 · 역량',
  dealers: '공식 대리점',
  notices: '공지사항',
  resources: '자료실',
  privacy: '개인정보처리방침',
};

/** '/ko/products/njs-ar301' → '제품 · 아라미드 하계 방염 자켓' */
export function pageLabel(path: string, productNames: Record<string, string> = {}): string {
  const m = /^\/(ko|en)(?:\/(.*))?$/.exec(path);
  if (!m) return path;
  const rest = m[2] ?? '';
  const en = m[1] === 'en' ? ' (영문)' : '';
  const prod = /^products\/([^/]+)$/.exec(rest);
  if (prod && prod[1] !== 'category') return `제품 · ${productNames[prod[1]] ?? prod[1]}${en}`;
  if (rest.startsWith('products/category/')) return `제품 분류${en}`;
  if (rest.startsWith('notices/')) return `공지 글${en}`;
  return (PAGE_LABEL[rest] ?? rest) + en;
}

/** KST 기준 날짜의 요일. 'YYYY-MM-DD' 는 그 날짜 그대로 해석한다. */
function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const avg = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
function share(rows: Row[], key: string): { n: number; total: number; p: number } {
  const total = sum(rows.map((r) => r.n));
  const n = rows.find((r) => r.key === key)?.n ?? 0;
  return { n, total, p: pct(n, total) };
}
function md(day: string): string {
  const [, m, d] = day.split('-');
  return `${Number(m)}.${Number(d)}(${WEEKDAY[weekdayOf(day)]})`;
}

export type StrategyInput = {
  daily: Daily[];
  breakdown: Breakdown | null;
  /** 이번 달 들어온 문의 수 (모르면 null). */
  monthInquiries: number | null;
  monthVisitors: number;
  /** 오늘 날짜 'YYYY-MM-DD' (KST). */
  today: string;
};

export function buildStrategies(inp: StrategyInput): Strategy[] {
  const out: Strategy[] = [];
  const days = inp.daily.filter((d) => d.day <= inp.today);
  const active = days.filter((d) => d.visitors > 0);

  // ── 요일 패턴: 2주 이상 쌓였을 때만 ──
  if (active.length >= 14) {
    const byWd = WEEKDAY.map((_, w) => avg(days.filter((d) => weekdayOf(d.day) === w).map((d) => d.visitors)));
    const best = byWd.indexOf(Math.max(...byWd));
    const prev = (best + 6) % 7;
    out.push({
      id: 'weekday-post',
      tag: 'chance',
      title: `${WEEKDAY[prev]}요일 저녁에 공지·블로그 글 올리기`,
      body: `방문자는 ${WEEKDAY[best]}요일에 가장 많습니다(평균 ${byWd[best].toFixed(1)}명). 전날 저녁에 새 소식을 올려 두면 그 흐름에 맞춰 보게 됩니다.`,
      why: `요일별 평균 방문자 · 최근 ${days.length}일`,
      action: { label: '공지 작성', href: '/admin/notices' },
      effect: '재방문 ↑',
      score: 70,
    });
    const wkend = avg([byWd[0], byWd[6]]);
    const wkday = avg(byWd.slice(1, 6));
    if (wkday > 0 && wkend / wkday < 0.6) {
      out.push({
        id: 'weekend-low',
        tag: 'info',
        title: `주말 방문은 평일의 ${pct(wkend, wkday)}%`,
        body: '기업 고객이 많아 주말이 낮은 건 자연스럽습니다. 글·공지는 평일 오전에 올리는 편이 좋습니다.',
        why: `주말 평균 ${wkend.toFixed(1)}명 · 평일 ${wkday.toFixed(1)}명`,
        score: 10,
      });
    }
  }

  // ── 지난주 대비 ──
  if (days.length >= 14) {
    const v7 = sum(days.slice(-7).map((d) => d.visitors));
    const p7 = sum(days.slice(-14, -7).map((d) => d.visitors));
    if (p7 >= 10) {
      const t = Math.round(((v7 - p7) / p7) * 100);
      if (t <= -10) {
        out.push({
          id: 'trend-down',
          tag: 'warn',
          title: `지난주보다 방문자가 ${Math.abs(t)}% 줄었어요`,
          body: '새 소식을 하나 올려 다시 들어올 이유를 만드세요. 공지는 첫 화면 팝업으로도 띄울 수 있습니다.',
          why: `최근 7일 ${v7}명 · 그 전 7일 ${p7}명`,
          action: { label: '공지 작성', href: '/admin/notices' },
          effect: '재방문 ↑',
          score: 90,
        });
      } else if (t >= 10) {
        out.push({
          id: 'trend-up',
          tag: 'good',
          title: `지난주보다 방문자가 ${t}% 늘었어요`,
          body: '이번 주에 올린 글·공지를 기록해 두세요. 같은 종류를 반복하면 효과를 다시 낼 수 있습니다.',
          why: `최근 7일 ${v7}명 · 그 전 7일 ${p7}명`,
          score: 30,
        });
      }
    }
  }

  // ── 가장 많이 온 날 ──
  if (active.length >= 7) {
    const peak = days.reduce((a, b) => (b.visitors > a.visitors ? b : a));
    const mean = avg(active.map((d) => d.visitors));
    if (peak.visitors >= mean * 1.6) {
      out.push({
        id: 'peak-day',
        tag: 'good',
        title: `${md(peak.day)}에 방문자가 가장 많았어요 (${peak.visitors}명)`,
        body: '그날 올린 글·공지나 보낸 안내가 있었는지 확인해 보세요. 같은 방식을 반복하면 효과를 다시 낼 수 있습니다.',
        why: `기간 평균 ${mean.toFixed(1)}명의 ${(peak.visitors / mean).toFixed(1)}배`,
        score: 25,
      });
    }
  }

  // ── 둘러보는 깊이 ──
  const tv = sum(days.map((d) => d.visitors));
  const tp = sum(days.map((d) => d.views));
  if (tv >= 30) {
    const per = tp / tv;
    if (per >= 2.5) {
      out.push({
        id: 'browse-to-inquiry',
        tag: 'chance',
        title: `방문자 1명이 평균 ${per.toFixed(1)}페이지를 봅니다`,
        body: '둘러보는 사람은 많은데 문의로 이어지는 길이 짧습니다. 제품 상세 아래 "견적 문의"·"방염작업복 안내"로 이어지는 버튼을 눈에 띄게 두세요.',
        why: `페이지뷰 ${tp.toLocaleString('ko-KR')} ÷ 방문자 ${tv.toLocaleString('ko-KR')}`,
        action: { label: '제품 관리', href: '/admin/products' },
        effect: '문의 연결 ↑',
        score: 55,
      });
    } else if (per < 1.6) {
      out.push({
        id: 'browse-shallow',
        tag: 'warn',
        title: `방문자 대부분이 한 페이지만 보고 나가요 (평균 ${per.toFixed(1)}페이지)`,
        body: '첫 화면에서 제품·안내 페이지로 가는 길이 잘 안 보일 수 있습니다. 메인 페이지에 대표 제품과 "방염작업복 안내" 링크를 올려 두세요.',
        why: `페이지뷰 ${tp.toLocaleString('ko-KR')} ÷ 방문자 ${tv.toLocaleString('ko-KR')}`,
        action: { label: '메인 페이지 편집', href: '/admin/edit' },
        effect: '둘러보기 ↑',
        score: 65,
      });
    }
  }

  // ── 문의 전환 ──
  if (inp.monthInquiries != null && inp.monthVisitors >= 50) {
    const rate = (inp.monthInquiries / inp.monthVisitors) * 100;
    if (rate < 1) {
      out.push({
        id: 'inquiry-rate',
        tag: 'chance',
        title: `이번 달 방문자 ${inp.monthVisitors}명 중 문의는 ${inp.monthInquiries}건`,
        body: '방문 대비 문의가 적습니다. 문의 페이지의 입력 칸을 줄이고, 전화·카카오톡 상담 버튼을 위쪽에 두면 문의 문턱이 낮아집니다.',
        why: `문의 ÷ 방문자 = ${rate.toFixed(1)}%`,
        action: { label: '문의 페이지 편집', href: '/admin/contact/edit' },
        effect: '문의 ↑',
        score: 60,
      });
    }
  }

  // ── 유입 경로 (기록이 충분히 쌓였을 때만) ──
  const b = inp.breakdown;
  const srcTotal = b ? sum(b.sources.map((r) => r.n)) : 0;
  if (b && srcTotal >= 30) {
    const ns = share(b.sources, 'naver_search');
    if (ns.p < 25) {
      out.push({
        id: 'naver-search-low',
        tag: 'chance',
        title: `네이버 검색으로 들어온 방문이 ${ns.p}%뿐이에요`,
        body: '네이버 서치어드바이저에서 새 페이지(방염작업복 안내·전기 방염복)의 수집을 요청하고, 사이트맵 제출 상태를 확인하세요.',
        why: `유입 ${srcTotal}건 중 네이버 검색 ${ns.n}건`,
        action: { label: '서치어드바이저 열기', href: 'https://searchadvisor.naver.com/', external: true },
        effect: '검색 유입 ↑',
        score: 75,
      });
    } else if (ns.p >= 45) {
      out.push({
        id: 'naver-search-good',
        tag: 'good',
        title: `방문의 ${ns.p}%가 네이버 검색에서 와요`,
        body: '검색 노출이 효과를 내고 있습니다. 같은 방식으로 다른 검색어(산업용 방염복, 한전 방염복) 안내 페이지를 늘려 보세요.',
        why: `유입 ${srcTotal}건 중 네이버 검색 ${ns.n}건`,
        score: 20,
      });
    }
    const blog = share(b.sources, 'naver_blog');
    if (blog.n === 0) {
      out.push({
        id: 'blog-none',
        tag: 'chance',
        title: '네이버 블로그에서 들어온 방문이 아직 없어요',
        body: '네이버는 "방염복" 같은 검색에 블로그 글을 위쪽에 보여줍니다. 주 1~2회 현장·제품 이야기를 올리고 글 끝에 홈페이지 링크를 거세요.',
        why: `유입 ${srcTotal}건 중 블로그 0건`,
        action: { label: '네이버 블로그 열기', href: 'https://blog.naver.com/', external: true },
        effect: '검색 유입 ↑',
        score: 68,
      });
    }
    const direct = share(b.sources, 'direct');
    if (direct.p >= 50) {
      out.push({
        id: 'direct-high',
        tag: 'info',
        title: `방문의 ${direct.p}%가 주소 직접 입력·즐겨찾기예요`,
        body: '이미 회사를 아는 분들이 주로 들어옵니다. 새 고객을 늘리려면 검색(네이버 서치어드바이저·블로그)과 광고 쪽을 키워야 합니다.',
        why: `유입 ${srcTotal}건 중 직접 ${direct.n}건`,
        score: 35,
      });
    }
    const kakao = share(b.sources, 'kakao');
    if (kakao.p >= 15) {
      out.push({
        id: 'kakao-good',
        tag: 'good',
        title: `카카오톡으로 공유된 링크로 ${kakao.p}%가 들어와요`,
        body: '고객끼리 링크를 나누고 있습니다. 제품 페이지 공유 미리보기(사진·제목)가 잘 나오는지 한 번 확인해 보세요.',
        why: `유입 ${srcTotal}건 중 카카오톡 ${kakao.n}건`,
        score: 15,
      });
    }
  }

  // ── 기기 ──
  const devTotal = b ? sum(b.devices.map((r) => r.n)) : 0;
  if (b && devTotal >= 20) {
    const mob = share(b.devices, 'mobile');
    if (mob.p >= 60) {
      out.push({
        id: 'mobile-first',
        tag: 'chance',
        title: `방문자의 ${mob.p}%가 휴대폰으로 봐요`,
        body: '휴대폰으로 문의 페이지와 제품 상세를 직접 열어 보세요. 전화 버튼·문의 버튼이 손가락 닿는 곳에 있는지가 문의 수를 가릅니다.',
        why: `방문자 ${devTotal}명 중 휴대폰 ${mob.n}명`,
        action: { label: '문의 페이지 보기', href: '/ko/contact/', external: true },
        effect: '문의 ↑',
        score: 50,
      });
    }
  }

  // ── 페이지: 안내 페이지가 잘 안 보일 때 ──
  const pageTotal = b ? sum(b.pages.map((r) => r.n)) : 0;
  if (b && pageTotal >= 60) {
    const guide = sum(b.pages.filter((r) => /^\/ko\/(fr-workwear|guide)/.test(r.key)).map((r) => r.n));
    if (pct(guide, pageTotal) < 5) {
      out.push({
        id: 'guide-low',
        tag: 'chance',
        title: '방염작업복 안내 페이지 방문이 적어요',
        body: '검색용으로 만든 안내 페이지(방염작업복·전기 방염복)가 사이트 안에서는 잘 안 보입니다. 메인 페이지 중간에 바로 가는 카드를 두세요.',
        why: `페이지뷰 ${pageTotal}건 중 안내 페이지 ${guide}건`,
        action: { label: '메인 페이지 편집', href: '/admin/edit' },
        effect: '둘러보기 ↑',
        score: 45,
      });
    }
  }

  // ── 유입 기록이 아직 어릴 때 ──
  if (!b || !b.since || srcTotal < 30) {
    const since = b?.since ? `${md(b.since)}부터` : '이제 막';
    out.push({
      id: 'tracking-young',
      tag: 'info',
      title: '유입 경로 기록이 쌓이는 중이에요',
      body: `어디서 들어왔는지·어느 페이지를 봤는지는 ${since} 기록하고 있습니다. 유입이 30건쯤 쌓이면 검색·블로그·휴대폰 관련 할 일이 여기에 나타납니다.`,
      why: `지금까지 유입 ${srcTotal}건`,
      score: 5,
    });
  }

  // ── 늘 해볼 만한 것 ──
  out.push({
    id: 'powerlink',
    tag: 'chance',
    title: '네이버 파워링크 "방염작업복" 소액으로 시작',
    body: '키워드 도구 기준 월 80회 검색으로 경쟁이 낮은 편입니다. 하루 예산을 작게 정해 검색 맨 위에 노출하고 반응을 보세요.',
    why: '네이버 키워드 도구 · 2026년 10월 조회',
    action: { label: '광고 센터 열기', href: 'https://searchad.naver.com/', external: true },
    effect: '검색 유입 ↑',
    score: 40,
  });

  return out.sort((a, b2) => b2.score - a.score);
}

/** ISO 주차 'YYYY-Www' (월요일 시작). 이번 주 체크 상태의 열쇠. */
export function isoWeek(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // 그 주의 목요일
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7) + 3); // 1주차 목요일
  const week = 1 + Math.round((d.getTime() - first.getTime()) / (7 * 86400000));
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
