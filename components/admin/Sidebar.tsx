'use client';

/**
 * 관리자 메뉴 — 리퀴드 글래스 (2026-12).
 *
 * 애플 iPadOS 26 처럼 가장자리에서 떨어져 떠 있는 유리 사이드바다.
 * 폭에 따라 세 가지로 보인다(모양은 admin-glass.css):
 *   1101px 이상    글자 + 아이콘 사이드바. 하위 메뉴는 아래로 펼친다.
 *   601~1100px     아이콘만 있는 막대(펼친 폴더블). 하위 메뉴는 옆에
 *                  작은 목록으로, 이름은 마우스를 올리면 뜬다.
 *   600px 이하     사이드바를 숨기고 아래쪽에 떠 있는 탭 막대(홈·문의·
 *                  상담·통계·전체) + 오른쪽 검색 원. '전체'는 모든 메뉴를
 *                  담은 유리 시트를 띄운다.
 * 선택 표시는 버튼마다 칠하지 않고 유리 조각 하나가 메뉴 사이를
 * 미끄러져 간다.
 */

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { useAdmin } from './AdminContext';
import {
  IcHome, IcInbox, IcNotice, IcProduct, IcFolder, IcStore, IcPen, IcUser, IcGear, IcChart, IcChat, IcSearch,
} from './AdminIcons';

/** 상단바의 검색을 여는 신호 — 휴대폰 검색 원에서 보낸다. */
export const OPEN_SEARCH_EVENT = 'nj-admin-open-search';

type Child = { href: string; label: string };
type RailItem = {
  key: string;
  href: string;
  label: string;
  icon: React.ReactNode;
  badge?: 'inq' | 'chat';
  children?: Child[];
};

const RAIL: RailItem[] = [
  { key: 'home', href: '/admin', label: '홈', icon: <IcHome /> },
  { key: 'inq', href: '/admin/inquiries', label: '문의 접수함', icon: <IcInbox />, badge: 'inq' },
  { key: 'chat', href: '/admin/chat', label: '실시간 상담', icon: <IcChat />, badge: 'chat' },
  { key: 'notice', href: '/admin/notices', label: '공지사항', icon: <IcNotice /> },
  {
    key: 'product', href: '/admin/products', label: '제품 관리', icon: <IcProduct />,
    children: [
      { href: '/admin/products', label: '제품 목록' },
      { href: '/admin/products/categories', label: '카테고리 (하위탭)' },
    ],
  },
  { key: 'res', href: '/admin/resources', label: '자료실', icon: <IcFolder /> },
  { key: 'dealer', href: '/admin/dealers', label: '대리점·거래처', icon: <IcStore /> },
  {
    key: 'pages', href: '/admin/edit', label: '페이지 편집', icon: <IcPen />,
    children: [
      { href: '/admin/edit', label: '메인 페이지' },
      { href: '/admin/about/edit', label: '회사소개' },
      { href: '/admin/contact/edit', label: '문의 페이지' },
      { href: '/admin/products-page/edit', label: '제품 라인업' },
      { href: '/admin/text', label: '텍스트 편집 (폼)' },
    ],
  },
  { key: 'stats', href: '/admin/analytics', label: '방문자 통계', icon: <IcChart /> },
  { key: 'acct', href: '/admin/accounts', label: '계정 관리', icon: <IcUser /> },
  { key: 'set', href: '/admin/settings', label: '설정', icon: <IcGear /> },
];

/** 현재 주소가 이 경로(또는 그 아래)인지. 홈은 정확히 일치할 때만. */
function under(pathname: string, href: string): boolean {
  if (href === '/admin') return pathname === '/admin' || pathname === '/admin/';
  return pathname === href || pathname.startsWith(href + '/');
}

export const BADGE_CACHE_KEY = 'nj_admin_inq_badge';

/**
 * 새 문의 개수 배지. 접수함 전체를 읽어 세는데, 화면을 옮길 때마다
 * 그러면 낭비라 60초 동안 sessionStorage 에 들고 있는다.
 */
export function useNewInquiryCount(pat: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!pat) return;
    try {
      const cached = window.sessionStorage.getItem(BADGE_CACHE_KEY);
      if (cached) {
        const { n, at } = JSON.parse(cached) as { n: number; at: number };
        if (Date.now() - at < 60_000) {
          setCount(n);
          return;
        }
      }
    } catch { /* 캐시 실패는 무시 */ }
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch('/api/admin/inquiries', {
          headers: { Authorization: `token ${pat}` },
        });
        if (!r.ok) return;
        const data = (await r.json()) as { items?: { status?: string }[] };
        const n = (data.items ?? []).filter((i) => i.status === 'new').length;
        if (cancelled) return;
        setCount(n);
        try {
          window.sessionStorage.setItem(BADGE_CACHE_KEY, JSON.stringify({ n, at: Date.now() }));
        } catch { /* 캐시 실패는 무시 */ }
      } catch { /* 오프라인이면 배지 없이 */ }
    })();
    return () => { cancelled = true; };
  }, [pat]);
  return count;
}

/**
 * 실시간 상담 배지.
 *
 * 문의 배지와 달리 캐시를 오래 두지 않는다 — 상담은 방문자가 기다리는
 * 중이라 1분 늦은 숫자는 쓸모가 없다. 15초마다 확인하고, 탭을 가려
 * 두면 멈춘다. 목록 전체가 아니라 숫자만 주는 엔드포인트를 쓴다.
 */
const CHAT_BADGE_POLL_MS = 15_000;

export function useChatWaitingCount(pat: string): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!pat) return;
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch('/api/admin/chat/summary', {
          headers: { Authorization: `token ${pat}` },
        });
        if (!r.ok) return;
        const p = (await r.json()) as { ok?: boolean; attention?: number };
        if (!cancelled && p.ok) setCount(p.attention ?? 0);
      } catch {
        /* 오프라인이면 배지 없이 */
      }
    };
    void load();
    const t = window.setInterval(() => {
      if (!document.hidden) void load();
    }, CHAT_BADGE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [pat]);
  return count;
}

export default function Sidebar() {
  const { state, logout } = useAdmin();
  const pathname = usePathname() ?? '';
  const pat = state.status === 'authenticated' ? state.pat : '';
  const newInquiries = useNewInquiryCount(pat);
  const chatWaiting = useChatWaitingCount(pat);
  const navRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  function isActive(item: RailItem): boolean {
    if (item.children) return item.children.some((c) => under(pathname, c.href));
    return under(pathname, item.href) && !RAIL.some((o) => o !== item && o.href !== item.href && o.href.startsWith(item.href + '/') && under(pathname, o.href));
  }
  function childActive(item: RailItem, c: Child): boolean {
    return under(pathname, c.href) && !item.children!.some((o) => o.href !== c.href && o.href.startsWith(c.href + '/') && under(pathname, o.href));
  }
  function badgeOf(item: RailItem): number | null {
    if (item.badge === 'inq') return newInquiries || null;
    if (item.badge === 'chat') return chatWaiting || null;
    return null;
  }
  const dotOf = (n: number | null) => (n ? <span className="ag-dot" key={n}>{n > 99 ? '99+' : n}</span> : null);

  // 화면을 옮기면: 넓은 사이드바에서는 지금 화면이 속한 묶음을 펼치고,
  // 시트는 닫는다.
  useEffect(() => {
    const parent = RAIL.find((i) => i.children && isActive(i));
    setOpen(parent ? parent.key : null);
    setSheet(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // 아이콘 막대일 때 옆 목록은 바깥을 누르거나 Esc 로 닫는다.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!navRef.current || navRef.current.contains(e.target as Node)) return;
      if (window.matchMedia('(max-width: 1100px)').matches) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSheet(false); if (window.matchMedia('(max-width: 1100px)').matches) setOpen(null); } };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, []);

  // 선택 표시 유리 조각 — 지금 화면의 메뉴 줄 위치를 재서 옮긴다.
  const [ind, setInd] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [indReady, setIndReady] = useState(false);
  const measure = useCallback(() => {
    const nav = navRef.current;
    const a = nav?.querySelector<HTMLElement>('.ag-side-link.is-active');
    if (!nav || !a || a.offsetParent === null) { setInd(null); return; }
    const r = nav.getBoundingClientRect();
    const b = a.getBoundingClientRect();
    setInd({ x: b.left - r.left - nav.clientLeft + nav.scrollLeft, y: b.top - r.top - nav.clientTop + nav.scrollTop, w: b.width, h: b.height });
  }, []);
  useLayoutEffect(() => { measure(); }, [measure, pathname, open]);
  useEffect(() => {
    const t = window.setTimeout(() => setIndReady(true), 80);
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver !== 'undefined' && navRef.current ? new ResizeObserver(measure) : null;
    if (ro && navRef.current) ro.observe(navRef.current);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, [measure]);

  const exitIcon = (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 14H3.5A1.5 1.5 0 0 1 2 12.5v-9A1.5 1.5 0 0 1 3.5 2H6M10.5 11.5 14 8l-3.5-3.5M14 8H6" />
    </svg>
  );
  const gridIcon = (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2" /><rect x="9" y="9" width="4.5" height="4.5" rx="1.2" />
    </svg>
  );

  const TABS = ['home', 'inq', 'chat', 'stats'].map((k) => RAIL.find((i) => i.key === k)!);
  const tabLabel: Record<string, string> = { home: '홈', inq: '문의', chat: '상담', stats: '통계' };

  return (
    <>
      <nav className="ag-side lg" aria-label="관리자 메뉴" ref={navRef}>
        <Link href="/admin" className="ag-side-brand" aria-label="관리자 홈">
          <span className="ag-side-mark"><img src="/brand/mark.png" alt="" /></span>
          <span className="ag-side-name"><b>NJ SAFETY</b><small>나정엔터프라이즈 · 관리자</small></span>
        </Link>
        <span
          className={`ag-side-ind${indReady ? ' is-ready' : ''}`}
          aria-hidden="true"
          style={ind ? { width: ind.w, height: ind.h, transform: `translate(${ind.x}px, ${ind.y}px)` } : { opacity: 0 }}
        />
        {RAIL.map((item) => {
          const active = isActive(item);
          const sep = item.key === 'stats' ? <span className="ag-side-sep" aria-hidden="true" /> : null;
          const inner = (
            <>
              <span className="ag-side-ic">{item.icon}</span>
              <span className="ag-side-label">{item.label}</span>
              {dotOf(badgeOf(item))}
              {item.children ? (
                <svg className="ag-side-chev" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M4.5 3 7.5 6l-3 3" /></svg>
              ) : null}
            </>
          );
          if (item.children) {
            const isOpen = open === item.key;
            return (
              <div key={item.key} className={`ag-side-item${isOpen ? ' is-open' : ''}`}>
                {sep}
                <button type="button" className={`ag-side-link${active ? ' is-active' : ''}`} aria-expanded={isOpen}
                  aria-label={item.label} onClick={() => setOpen(isOpen ? null : item.key)}>
                  {inner}
                </button>
                <span className="ag-tip">{item.label}</span>
                {isOpen ? (
                  <div className="ag-sub" role="menu" aria-label={item.label}>
                    <span className="ag-sub-head">{item.label}</span>
                    {item.children.map((c) => (
                      <Link key={c.href} href={c.href} role="menuitem" className={childActive(item, c) ? 'is-active' : ''}>{c.label}</Link>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          }
          return (
            <div key={item.key} className="ag-side-item">
              {sep}
              <Link href={item.href} className={`ag-side-link${active ? ' is-active' : ''}`} aria-label={item.label} aria-current={active ? 'page' : undefined}>
                {inner}
              </Link>
              <span className="ag-tip">{item.label}</span>
            </div>
          );
        })}
        <div className="ag-side-foot">
          <div className="ag-side-item">
            <a href="/ko/" target="_blank" rel="noreferrer" className="ag-side-link is-site" aria-label="사이트 보기 (새 창)">
              <span className="ag-side-ic"><img src="/brand/mark.png" alt="" /></span>
              <span className="ag-side-label">사이트 보기 ↗</span>
            </a>
            <span className="ag-tip">사이트 보기 ↗</span>
          </div>
          <div className="ag-side-item">
            <button type="button" className="ag-side-link" aria-label="로그아웃" onClick={logout}>
              <span className="ag-side-ic">{exitIcon}</span>
              <span className="ag-side-label">로그아웃</span>
            </button>
            <span className="ag-tip">로그아웃</span>
          </div>
        </div>
      </nav>

      {/* 휴대폰: 떠 있는 탭 막대 + 검색 원 */}
      <nav className="ag-tabbar lg" aria-label="관리자 메뉴">
        {TABS.map((t) => {
          const active = isActive(t);
          return (
            <Link key={t.key} href={t.href} className={`ag-tab${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
              <span className="ag-tab-ic">{t.icon}{dotOf(badgeOf(t))}</span>
              <span>{tabLabel[t.key]}</span>
            </Link>
          );
        })}
        <button type="button" className={`ag-tab${sheet ? ' is-active' : ''}`} aria-expanded={sheet} onClick={() => setSheet((v) => !v)}>
          <span className="ag-tab-ic">{gridIcon}</span>
          <span>전체</span>
        </button>
      </nav>
      <button type="button" className="ag-fab lg" aria-label="검색" onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}>
        <IcSearch />
      </button>

      {sheet && mounted
        ? createPortal(
          <div className="ag-sheet-wrap" onClick={() => setSheet(false)}>
            <div className="ag-sheet lg" role="dialog" aria-label="전체 메뉴" onClick={(e) => e.stopPropagation()}>
              <span className="ag-sheet-grip" aria-hidden="true" />
              <div className="ag-sheet-grid">
                {RAIL.flatMap((item) => (item.children ? item.children.map((c) => ({ ...c, icon: item.icon, key: c.href, badge: undefined as RailItem['badge'] })) : [{ href: item.href, label: item.label, icon: item.icon, key: item.key, badge: item.badge }])).map((x) => (
                  <Link key={x.key} href={x.href} className={`ag-sheet-item${under(pathname, x.href) ? ' is-active' : ''}`}>
                    <span className="ag-sheet-ic">{x.icon}{x.badge ? dotOf(x.badge === 'inq' ? newInquiries : chatWaiting) : null}</span>
                    <span>{x.label}</span>
                  </Link>
                ))}
                <a href="/ko/" target="_blank" rel="noreferrer" className="ag-sheet-item">
                  <span className="ag-sheet-ic"><img src="/brand/mark.png" alt="" /></span><span>사이트 보기 ↗</span>
                </a>
                <button type="button" className="ag-sheet-item" onClick={logout}>
                  <span className="ag-sheet-ic">{exitIcon}</span><span>로그아웃</span>
                </button>
              </div>
            </div>
          </div>,
          document.querySelector('.admin-glass') ?? document.body,
        )
        : null}
    </>
  );
}
