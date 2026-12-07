'use client';

/**
 * 유리 창 상단바 — 왼쪽 회사 블록, 가운데 검색 알약, 오른쪽 설정 버튼과
 * 인사말·아바타 메뉴. 레퍼런스의 "Northwind CRM / Ask Nova / Hi, Mira"
 * 자리에 해당한다.
 *
 * 검색(⌘K)은 예전에 홈 화면에만 있었는데, 상단바가 모든 화면에 있으니
 * 여기서 연다. 어느 화면에서든 ⌘K 로 공지·제품·화면을 찾는다.
 */

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useAdmin } from './AdminContext';
import AdminSearch from './AdminSearch';
import { IcGear } from './AdminIcons';
import { OPEN_SEARCH_EVENT } from './Sidebar';

function hello(): string {
  const h = new Date().getHours();
  if (h < 6) return '늦은 밤이에요';
  if (h < 12) return '좋은 아침이에요';
  if (h < 18) return '안녕하세요';
  return '좋은 저녁이에요';
}

export default function GlassTopbar() {
  const { state, logout } = useAdmin();
  const pat = state.status === 'authenticated' ? state.pat : '';
  const login = state.status === 'authenticated' ? state.login : '';
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // 인사말은 시각에 따라 달라 서버 렌더와 어긋나지 않게 마운트 뒤에 채운다.
  const [greet, setGreet] = useState('안녕하세요');
  const userRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { setGreet(hello()); }, []);

  // 휴대폰의 검색 원(Sidebar)이 보내는 신호로도 연다.
  useEffect(() => {
    const open = () => setSearchOpen(true);
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, open);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (userRef.current && !userRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const initial = (login || '?').slice(0, 1).toUpperCase();

  return (
    <header className="ag-top">
      <Link href="/admin" className="ag-org" aria-label="관리자 홈">
        <span className="ag-org-thumb">
          <img src="/brand/mark.png" alt="" />
          <i aria-hidden="true" />
        </span>
        <span className="ag-org-name">
          <b>NJ SAFETY</b>
          <span>나정엔터프라이즈 · 관리자</span>
        </span>
      </Link>

      <button type="button" className="ag-search lg" onClick={() => setSearchOpen(true)}>
        <i className="ag-orb" aria-hidden="true" />
        <span>공지·제품·화면 검색</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="ag-right">
        <Link href="/admin/settings" className="ag-iconbtn lg" aria-label="설정">
          <IcGear />
        </Link>
        <div className="ag-user" ref={userRef}>
          <button
            type="button"
            className="ag-user-btn lg"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className="ag-avatar">{initial}<i aria-hidden="true" /></span>
            <span className="ag-user-hi">{greet}, <b>{login}</b></span>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M3 4.5 6 7.5l3-3" />
            </svg>
          </button>
          {menuOpen ? (
            <div className="ag-menu lg" role="menu">
              <Link href="/admin/accounts" role="menuitem">내 계정 · 비밀번호</Link>
              <a href="/ko/" target="_blank" rel="noreferrer" role="menuitem">사이트 보기 ↗</a>
              <hr />
              <button type="button" role="menuitem" onClick={logout}>로그아웃</button>
            </div>
          ) : null}
        </div>
      </div>

      {searchOpen && pat ? <AdminSearch pat={pat} onClose={() => setSearchOpen(false)} /> : null}
    </header>
  );
}
