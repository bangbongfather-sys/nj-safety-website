'use client';

/**
 * 관리자 아이콘 바 (2026-12 개편).
 *
 * 레퍼런스처럼 유리 창 왼쪽 바깥에 따로 떠 있는 세로 알약이다. 글자
 * 메뉴 대신 아이콘만 두고, 마우스를 올리면 오른쪽에 이름표가 뜬다.
 * 선택된 화면은 파란 원, 처리할 일이 있으면 빨간 숫자 점.
 *
 * 하위 화면이 있는 항목(제품, 페이지 편집)은 누르면 옆에 작은 목록이
 * 열린다 — 아이콘만으로는 하위 화면까지 다 늘어놓을 자리가 없다.
 * 좁은 화면에서는 아래쪽 독으로 바뀐다(admin-glass.css).
 */

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAdmin } from './AdminContext';
import {
  IcHome, IcInbox, IcNotice, IcProduct, IcFolder, IcStore, IcPen, IcUser, IcGear, IcChart, IcChat,
} from './AdminIcons';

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
  const [open, setOpen] = useState<string | null>(null);
  const railRef = useRef<HTMLElement | null>(null);
  // 선택 표시(주황 원)는 버튼마다 따로 칠하지 않고 원 하나를 옮긴다 —
  // 레퍼런스처럼 이전 메뉴에서 새 메뉴로 미끄러져 가는 움직임.
  const [ind, setInd] = useState<{ x: number; y: number; s: number } | null>(null);
  const [indReady, setIndReady] = useState(false);
  const measure = useCallback(() => {
    const rail = railRef.current;
    const btn = rail?.querySelector<HTMLElement>('.ag-rail-btn.is-active');
    if (!rail || !btn) { setInd(null); return; }
    const r = rail.getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    setInd({
      x: b.left - r.left - rail.clientLeft + rail.scrollLeft,
      y: b.top - r.top - rail.clientTop + rail.scrollTop,
      s: b.width,
    });
  }, []);
  useLayoutEffect(() => { measure(); }, [measure, pathname]);
  useEffect(() => {
    // 첫 위치는 움직임 없이 놓고, 그다음부터 미끄러지게.
    const t = window.setTimeout(() => setIndReady(true), 60);
    window.addEventListener('resize', measure);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', measure); };
  }, [measure]);

  // 화면을 옮기면 열린 하위 목록을 닫는다.
  useEffect(() => { setOpen(null); }, [pathname]);

  // 바깥을 누르거나 Esc 를 누르면 닫는다.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (railRef.current && !railRef.current.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function isActive(item: RailItem): boolean {
    if (item.children) return item.children.some((c) => under(pathname, c.href));
    // 하위 목록을 가진 항목이 더 정확히 맞으면 그쪽이 선택된 것으로 본다.
    return under(pathname, item.href) && !RAIL.some((o) => o !== item && o.href !== item.href && o.href.startsWith(item.href + '/') && under(pathname, o.href));
  }

  function badgeOf(item: RailItem): number | null {
    if (item.badge === 'inq') return newInquiries || null;
    if (item.badge === 'chat') return chatWaiting || null;
    return null;
  }

  return (
    <nav className={`ag-rail${ind ? ' has-ind' : ''}`} aria-label="관리자 메뉴" ref={railRef}>
      <span
        className={`ag-rail-ind${indReady ? ' is-ready' : ''}`}
        aria-hidden="true"
        style={ind ? { width: ind.s, height: ind.s, transform: `translate(${ind.x}px, ${ind.y}px)` } : { opacity: 0 }}
      />
      {RAIL.map((item, i) => {
        const active = isActive(item);
        const n = badgeOf(item);
        // key 를 숫자로 두어 숫자가 바뀔 때마다 톡 튀어나오는 움직임을 다시 튼다.
        const dot = n ? <span className="ag-dot" key={n}>{n > 99 ? '99+' : n}</span> : null;
        const sep = i === 7 ? <span className="ag-rail-sep" aria-hidden="true" /> : null;
        if (item.children) {
          const isOpen = open === item.key;
          return (
            <span key={item.key} style={{ display: 'contents' }}>
              {sep}
              <div className={`ag-rail-item${isOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className={`ag-rail-btn${active ? ' is-active' : ''}`}
                  aria-label={item.label}
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : item.key)}
                >
                  {item.icon}
                  {dot}
                </button>
                <span className="ag-tip">{item.label}</span>
                {isOpen ? (
                  <div className="ag-fly" role="menu" aria-label={item.label}>
                    <span className="ag-fly-head">{item.label}</span>
                    {item.children.map((c) => (
                      <Link
                        key={c.href}
                        href={c.href}
                        role="menuitem"
                        className={under(pathname, c.href) && !item.children!.some((o) => o.href !== c.href && o.href.startsWith(c.href + '/') && under(pathname, o.href)) ? 'is-active' : ''}
                      >
                        {c.label}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
            </span>
          );
        }
        return (
          <span key={item.key} style={{ display: 'contents' }}>
            {sep}
            <div className="ag-rail-item">
              <Link
                href={item.href}
                className={`ag-rail-btn${active ? ' is-active' : ''}`}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
              >
                {item.icon}
                {dot}
              </Link>
              <span className="ag-tip">{item.label}</span>
            </div>
          </span>
        );
      })}
      <span className="ag-rail-sep" aria-hidden="true" />
      <div className="ag-rail-item">
        <a href="/ko/" target="_blank" rel="noreferrer" className="ag-rail-btn is-site" aria-label="사이트 보기 (새 창)">
          <img src="/brand/mark.png" alt="" />
        </a>
        <span className="ag-tip">사이트 보기 ↗</span>
      </div>
      <div className="ag-rail-item">
        <button type="button" className="ag-rail-btn" aria-label="로그아웃" onClick={logout}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 14H3.5A1.5 1.5 0 0 1 2 12.5v-9A1.5 1.5 0 0 1 3.5 2H6M10.5 11.5 14 8l-3.5-3.5M14 8H6" />
          </svg>
        </button>
        <span className="ag-tip">로그아웃</span>
      </div>
    </nav>
  );
}
