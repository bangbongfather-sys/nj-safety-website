'use client';

/**
 * 관리자 홈 — 대시보드 (2026-12 개편).
 *
 * 레퍼런스 대시보드의 위젯 구성을 그대로 따르되, 칸마다 우리 데이터를
 * 넣는다. 숫자는 전부 실제 값이다(꾸민 값 없음). 불러오지 못한 값은
 * '—' 로 둔다.
 *
 *   게이지 카드 (Quota 자리)       오늘/이번 달 방문자 — 최근 최고치 대비
 *     └ 아래 타일 3개              문의 접수함 · 실시간 상담 · 공지 작성
 *   미디어 카드 (Acme Corp 자리)   최근 문의를 한 건씩 넘겨 보기, 세로 막대는 처리율
 *   초록 카드 (Email sequences)    실시간 상담 대기 — 토글은 이 화면 자동 새로고침
 *   회색 카드 (Lead scoring)       사이트 반영 — 마지막 저장 시각
 *   큰 숫자 카드                   이번 달 방문자 + 30일 추이
 *   파랑/회색 작은 타일            공지 · 제품/자료
 *   LIVE 카드                     공개 사이트 바로가기
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAdmin } from '@/components/admin/AdminContext';
import { RESUME_KEY } from '@/components/admin/AdminShell';
import { IcInbox, IcChat, IcNotice, IcResume, IcChart } from '@/components/admin/AdminIcons';
import { ghGetFile, ghListDir } from '@/lib/admin/github';
import { useCountUp } from '@/lib/admin/useCountUp';
import './dashboard.css';

type Inquiry = {
  id: string;
  receivedAt: string;
  status: 'new' | 'done';
  inquiryLabel: string;
  contactName: string;
  company?: string;
};

type Daily = { day: string; views: number; visitors: number };
type Monthly = { month: string; views: number; visitors: number };
type Stats = {
  summary: { todayViews: number; todayVisitors: number; monthViews: number; monthVisitors: number; totalViews: number };
  daily: Daily[];
  monthly: Monthly[];
};

type HomeData = {
  inquiries: Inquiry[] | null;
  noticeCount: number | null;
  latestNotice: { title: string; date: string } | null;
  productCount: number | null;
  resourceCount: number | null;
  staffCount: number | null;
  lastDeploy: { date: string; author?: string } | null;
  stats: Stats | null;
  chat: { attention: number; waiting: number; unread: number } | null;
};

const REFRESH_KEY = 'nj_admin_dash_autorefresh';

function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

function todayLabel(): string {
  const d = new Date();
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
}

/** 회사명(없으면 담당자)에서 카드에 크게 쓸 두 글자. */
function initials(i: Inquiry): string {
  const src = (i.company || i.contactName || '?').replace(/\(주\)|㈜|주식회사/g, '').trim();
  if (/^[A-Za-z]/.test(src)) {
    const w = src.split(/\s+/);
    return ((w[0]?.[0] ?? '') + (w[1]?.[0] ?? w[0]?.[1] ?? '')).toUpperCase();
  }
  return src.slice(0, 2);
}

/* ── 게이지 ─────────────────────────────────────────────────────────
 * 아래가 열린 240° 호. 레퍼런스처럼 파랑→청록→노랑→주황 그라데이션이
 * 값만큼 칠해지고, 끝에 흰 손잡이가 붙는다. */
const G_START = 150; // 도(°), 시계 방향
const G_SWEEP = 240;
function polar(cx: number, cy: number, r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}
function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const s = polar(cx, cy, r, from);
  const e = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
}

function Gauge({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(1, pct));
  const cx = 120, cy = 118, r = 96;
  const end = G_START + G_SWEEP * Math.max(p, 0.001);
  const knob = polar(cx, cy, r, end);
  return (
    <svg viewBox="0 0 240 210" className="dg-gauge" aria-hidden="true">
      <defs>
        <linearGradient id="dgGrad" x1="0" y1="1" x2="1" y2="0">
          {/* 주황 한 톤의 명암만으로 — 여러 색을 섞지 않는다 */}
          <stop offset="0%" stopColor="#7a4a2c" />
          <stop offset="55%" stopColor="#d9722e" />
          <stop offset="100%" stopColor="#f2b07c" />
        </linearGradient>
      </defs>
      <path d={arcPath(cx, cy, r, G_START, G_START + G_SWEEP)} className="dg-gauge-track" />
      {p > 0 ? <path d={arcPath(cx, cy, r, G_START, end)} className="dg-gauge-fill" stroke="url(#dgGrad)" /> : null}
      <circle cx={knob.x} cy={knob.y} r="9" className="dg-gauge-knob" />
      <circle cx={knob.x} cy={knob.y} r="4" fill="#d9722e" />
    </svg>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 220, h = 54, max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - (v / max) * (h - 10)]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w} ${h} L0 ${h} Z`;
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="dg-spark" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="dgSpark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d9722e" stopOpacity=".4" />
          <stop offset="100%" stopColor="#d9722e" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#dgSpark)" />
      <path d={line} fill="none" stroke="#f0a46e" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <circle cx={lx} cy={ly} r="3.5" fill="currentColor" />
    </svg>
  );
}

export default function AdminHome() {
  const { state } = useAdmin();
  const pat = state.status === 'authenticated' ? state.pat : '';

  const [data, setData] = useState<HomeData>({
    inquiries: null, noticeCount: null, latestNotice: null, productCount: null,
    resourceCount: null, staffCount: null, lastDeploy: null, stats: null, chat: null,
  });
  const [monthView, setMonthView] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [inqIdx, setInqIdx] = useState(0);
  const [resume, setResume] = useState<{ path: string; label: string } | null>(null);
  const [today, setToday] = useState('');

  useEffect(() => {
    setToday(todayLabel());
    try {
      const raw = window.localStorage.getItem(RESUME_KEY);
      if (raw) {
        const r = JSON.parse(raw) as { path: string; label: string; at: number };
        if (Date.now() - r.at < 7 * 24 * 3600_000) setResume({ path: r.path, label: r.label });
      }
      const ar = window.localStorage.getItem(REFRESH_KEY);
      if (ar === '0') setAutoRefresh(false);
    } catch { /* 저장소가 막혀 있으면 기본값 */ }
  }, []);

  const patch = useCallback((p: Partial<HomeData>) => setData((d) => ({ ...d, ...p })), []);
  const auth = useMemo(() => ({ Authorization: `token ${pat}` }), [pat]);

  const loadLive = useCallback(async () => {
    if (!pat) return;
    try {
      const r = await fetch('/api/admin/inquiries', { headers: auth });
      const p = (await r.json()) as { items?: Inquiry[] };
      patch({ inquiries: Array.isArray(p.items) ? p.items : [] });
    } catch { /* 이전 값 유지 */ }
    try {
      const r = await fetch('/api/admin/chat/summary', { headers: auth });
      const p = (await r.json()) as { ok?: boolean; attention?: number; waiting?: number; unread?: number };
      if (p.ok) patch({ chat: { attention: p.attention ?? 0, waiting: p.waiting ?? 0, unread: p.unread ?? 0 } });
    } catch { /* 이전 값 유지 */ }
    try {
      const r = await fetch('/api/admin/stats?days=30', { headers: auth });
      const p = (await r.json()) as { ok?: boolean } & Stats;
      // 요약이 빠진 응답이면 통계 카드만 '—' 로 두고 화면은 그대로 그린다.
      if (p.ok && p.summary) patch({ stats: { summary: p.summary, daily: p.daily ?? [], monthly: p.monthly ?? [] } });
    } catch { /* 이전 값 유지 */ }
  }, [pat, auth, patch]);

  // 문의·상담·방문자 — 자주 바뀌는 값
  useEffect(() => { void loadLive(); }, [loadLive]);
  useEffect(() => {
    if (!autoRefresh || !pat) return;
    const t = window.setInterval(() => { if (!document.hidden) void loadLive(); }, 30_000);
    return () => window.clearInterval(t);
  }, [autoRefresh, pat, loadLive]);

  // 공지·제품·자료·계정·배포 — 한 번만
  useEffect(() => {
    if (!pat) return;
    let cancelled = false;
    const set = (p: Partial<HomeData>) => { if (!cancelled) patch(p); };
    void (async () => {
      try {
        const f = await ghGetFile(pat, 'data/notices.json');
        const notices = (JSON.parse(f?.content ?? '{}').notices ?? []) as { titleKo?: string; date?: string }[];
        const latest = [...notices].sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? 1 : -1))[0];
        set({ noticeCount: notices.length, latestNotice: latest ? { title: latest.titleKo ?? '', date: latest.date ?? '' } : null });
      } catch { /* — */ }
    })();
    void (async () => {
      try {
        const files = await ghListDir(pat, 'data/products');
        set({ productCount: files.filter((p) => p.endsWith('.json')).length });
      } catch { /* — */ }
    })();
    void (async () => {
      try {
        const f = await ghGetFile(pat, 'data/site-resources.json');
        const res = JSON.parse(f?.content ?? '{}') as { catalog?: unknown; documents?: unknown[] };
        set({ resourceCount: (res.documents?.length ?? 0) + (res.catalog ? 1 : 0) });
      } catch { /* — */ }
    })();
    void (async () => {
      try {
        const r = await fetch('/api/admin/users', { headers: { Authorization: `token ${pat}` } });
        const p = (await r.json()) as { users?: unknown[] };
        set({ staffCount: p.users?.length ?? null });
      } catch { /* — */ }
    })();
    void (async () => {
      try {
        const r = await fetch('/api/admin/gh/commits?sha=main&per_page=1', { headers: { Authorization: `token ${pat}` } });
        const commits = (await r.json()) as { commit?: { author?: { date?: string; name?: string } } }[];
        const c = commits[0]?.commit?.author;
        set({ lastDeploy: c?.date ? { date: c.date, author: c.name } : null });
      } catch { /* — */ }
    })();
    return () => { cancelled = true; };
  }, [pat, patch]);

  function toggleAuto() {
    setAutoRefresh((v) => {
      try { window.localStorage.setItem(REFRESH_KEY, v ? '0' : '1'); } catch { /* 이번 방문만 */ }
      return !v;
    });
  }

  /* ── 파생 값 ── */
  const inqs = data.inquiries ?? [];
  const newCount = inqs.filter((i) => i.status === 'new').length;
  const doneRate = inqs.length ? Math.round((inqs.filter((i) => i.status === 'done').length / inqs.length) * 100) : 0;
  const cur = inqs.length ? inqs[Math.min(inqIdx, inqs.length - 1)] : null;

  const gauge = useMemo(() => {
    const s = data.stats;
    if (!s) return null;
    if (monthView) {
      const months = s.monthly;
      const thisM = s.summary.monthVisitors;
      const prev = months.length >= 2 ? months[months.length - 2].visitors : 0;
      const best = Math.max(thisM, ...months.map((m) => m.visitors), 1);
      return {
        value: thisM, best, pct: thisM / best,
        label: '이번 달 방문자', compare: prev, compareLabel: '지난달',
        diff: prev ? Math.round(((thisM - prev) / prev) * 100) : null,
      };
    }
    const days = s.daily;
    const t = s.summary.todayVisitors;
    const past = days.slice(0, -1).map((d) => d.visitors);
    const avg = past.length ? past.reduce((a, b) => a + b, 0) / past.length : 0;
    const best = Math.max(t, ...days.map((d) => d.visitors), 1);
    return {
      value: t, best, pct: t / best,
      label: '오늘 방문자', compare: Math.round(avg), compareLabel: '30일 평균',
      diff: avg ? Math.round(((t - avg) / avg) * 100) : null,
    };
  }, [data.stats, monthView]);

  const deployLabel = useMemo(() => {
    if (!data.lastDeploy) return '—';
    const d = new Date(data.lastDeploy.date);
    const sameDay = d.toDateString() === new Date().toDateString();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return sameDay ? `오늘 ${hm}` : `${d.getMonth() + 1}.${d.getDate()} ${hm}`;
  }, [data.lastDeploy]);

  const fmt = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('ko-KR'));

  // 레퍼런스처럼 숫자·게이지가 0에서 차오른다(새로고침 땐 이전 값에서 이어서).
  const gaugeNum = useCountUp(gauge ? gauge.value : null);
  const gaugePct = useCountUp(gauge ? gauge.pct : null, 1300);
  const monthNum = useCountUp(data.stats ? data.stats.summary.monthVisitors : null);
  const noticeNum = useCountUp(data.noticeCount, 800);
  const productNum = useCountUp(data.productCount, 800);

  return (
    <div className="dg">
      <div className="dg-top">
        <span className="dg-date">{today}</span>
        {resume ? (
          <Link href={resume.path} className="dg-resume">
            <IcResume stroke="currentColor" />
            <span>이어서: {resume.label}</span>
          </Link>
        ) : null}
      </div>

      <div className="dg-grid">
        {/* ── 게이지 카드 ── */}
        <section className="ag-card dg-quota">
          <div className="ag-card-head">
            <div>
              <div className="ag-card-title">방문자</div>
              <div className="ag-card-sub">{monthView ? '이번 달 · 월별 최고치 대비' : '오늘 · 최근 30일 최고치 대비'}</div>
            </div>
            <button type="button" className="ag-toggle" aria-pressed={monthView} onClick={() => setMonthView((v) => !v)}>
              월간 <i />
            </button>
          </div>
          <div className="dg-gauge-wrap">
            <span className="dg-gauge-top">최고 {fmt(gauge?.best ?? null)}명</span>
            <Gauge pct={gaugePct ?? 0} />
            <div className="dg-gauge-center">
              <span className="dg-gauge-label">{gauge?.label ?? '방문자'}</span>
              <b className="dg-gauge-num">{fmt(gaugeNum)}<small>명</small></b>
              <span className="dg-gauge-meta">
                {gauge ? `${gauge.compareLabel} ${fmt(gauge.compare)}명` : '불러오는 중…'}
              </span>
              {gauge && gauge.diff != null ? (
                <span className="ag-pill">
                  {gauge.compareLabel}보다 {gauge.diff >= 0 ? '+' : ''}{gauge.diff}%
                </span>
              ) : null}
            </div>
            <span className="dg-gauge-min">0</span>
            <span className="dg-gauge-max">{fmt(gauge?.best ?? null)}</span>
          </div>
          <div className="dg-quick">
            <Link href="/admin/inquiries" className={`dg-qtile${newCount ? ' is-on' : ''}`}>
              <IcInbox />
              <span>문의 접수함</span>
              {newCount ? <em>{newCount}</em> : null}
            </Link>
            <Link href="/admin/chat" className={`dg-qtile${data.chat?.attention ? ' is-on' : ''}`}>
              <IcChat />
              <span>실시간 상담</span>
              {data.chat?.attention ? <em>{data.chat.attention}</em> : null}
            </Link>
            <Link href="/admin/notices" className="dg-qtile">
              <IcNotice />
              <span>공지 작성</span>
            </Link>
          </div>
        </section>

        {/* ── 최근 문의 (미디어 카드) ── */}
        <section className="ag-card dg-media">
          <div className="dg-art dg-swap" key={`art-${cur?.id ?? "none"}`}>
            <b>{cur ? initials(cur) : '—'}</b>
            <span>{cur ? (cur.status === 'new' ? 'NEW INQUIRY' : 'ANSWERED') : 'NO INQUIRY'}</span>
          </div>
          <div className="dg-media-body dg-swap" key={`body-${cur?.id ?? "none"}`}>
            <div className="dg-media-meta">
              <span>최근 문의</span>
              {cur ? (
                <span className={`ag-pill ${cur.status === 'new' ? 'is-accent' : ''}`}>{cur.status === 'new' ? '새 문의' : '처리 완료'}</span>
              ) : null}
            </div>
            <h3 className="dg-media-title">
              {cur ? `${cur.company || cur.contactName} · ${cur.inquiryLabel}` : data.inquiries ? '아직 접수된 문의가 없습니다' : '불러오는 중…'}
            </h3>
            <p className="dg-media-sub">
              {cur ? `${cur.contactName} · ${relTime(cur.receivedAt)} · ${inqIdx + 1}/${inqs.length}` : ' '}
            </p>
            <div className="dg-controls">
              <button type="button" className="dg-ctl" aria-label="새로고침" onClick={() => void loadLive()}>
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M13.5 8A5.5 5.5 0 1 1 11.8 4M13.5 2.5V5.5H10.5" /></svg>
              </button>
              <button type="button" className="dg-ctl" aria-label="이전 문의" disabled={!inqs.length || inqIdx === 0} onClick={() => setInqIdx((i) => Math.max(0, i - 1))}>
                <svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 3h1.6v10H4zM13 3.2v9.6L6.4 8z" /></svg>
              </button>
              <Link href={cur ? `/admin/inquiries#${cur.id}` : '/admin/inquiries'} className="dg-ctl is-main" aria-label="문의 열기">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
              </Link>
              <button type="button" className="dg-ctl" aria-label="다음 문의" disabled={!inqs.length || inqIdx >= inqs.length - 1} onClick={() => setInqIdx((i) => Math.min(inqs.length - 1, i + 1))}>
                <svg viewBox="0 0 16 16" fill="currentColor"><path d="M10.4 3H12v10h-1.6zM3 3.2v9.6L9.6 8z" /></svg>
              </button>
              <Link href="/admin/inquiries" className="dg-ctl" aria-label="문의 전체 보기">
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 4h10M3 8h10M3 12h6" /></svg>
              </Link>
            </div>
          </div>
          <div className="dg-vbar" title="처리율 = 처리 완료 ÷ 전체 문의">
            <div className="dg-vbar-track"><i style={{ height: `${doneRate}%` }} /></div>
            <span>{inqs.length ? `${doneRate}%` : '—'}</span>
            <small>처리율</small>
          </div>
        </section>

        {/* ── 초록 카드: 실시간 상담 ── */}
        <section className="ag-card dg-green">
          <div className="ag-card-head">
            <div>
              <div className="ag-card-title">실시간 상담</div>
              <div className="ag-card-sub">홈페이지 채팅</div>
            </div>
            <button type="button" className="ag-toggle" aria-pressed={autoRefresh} onClick={toggleAuto} title="이 화면을 30초마다 새로 불러옵니다">
              <i />
            </button>
          </div>
          <div className="dg-green-art" aria-hidden="true">
            <svg viewBox="0 0 96 80">
              <defs>
                <linearGradient id="dgBub" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#e9e3dd" /></linearGradient>
              </defs>
              <rect x="22" y="6" width="52" height="34" rx="10" fill="#ffffff" opacity=".25" />
              <path d="M14 22a10 10 0 0 1 10-10h48a10 10 0 0 1 10 10v26a10 10 0 0 1-10 10H40l-14 12v-12h-2a10 10 0 0 1-10-10z" fill="url(#dgBub)" />
              <circle cx="36" cy="35" r="4" fill="#d9722e" /><circle cx="48" cy="35" r="4" fill="#d9722e" opacity=".65" /><circle cx="60" cy="35" r="4" fill="#d9722e" opacity=".35" />
            </svg>
          </div>
          <div className="dg-card-foot">
            <span className="dg-foot-stat">
              <svg viewBox="0 0 16 16" fill="currentColor" width="13" height="13"><path d="M14.5 1.5 1.5 7l5 2 2 5z" /></svg>
              <b>{data.chat ? data.chat.waiting : '—'}</b> 대기 · 안 읽음 {data.chat ? data.chat.unread : '—'}
            </span>
            <Link href="/admin/chat" className="dg-round" aria-label="실시간 상담 열기">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M8 2v6M4.5 4.2a5 5 0 1 0 7 0" /></svg>
            </Link>
          </div>
        </section>

        {/* ── 회색 카드: 사이트 반영 ── */}
        <section className="ag-card dg-deploy">
          <div className="ag-card-head">
            <div>
              <div className="ag-card-title">사이트 반영</div>
              <div className="ag-card-sub">마지막 저장</div>
            </div>
          </div>
          <div className="dg-dial" aria-hidden="true">
            <svg viewBox="0 0 64 64">
              <circle cx="32" cy="32" r="27" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeOpacity=".16" />
              <path d="M14 38a18 18 0 0 1 36 0" fill="none" stroke="#d9722e" strokeWidth="4" strokeLinecap="round" />
              <path d="M32 38 41 25" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              <circle cx="32" cy="38" r="3.5" fill="currentColor" />
            </svg>
          </div>
          <div className="dg-card-foot">
            <span className="dg-foot-stat"><b>{deployLabel}</b>{data.lastDeploy?.author ? ` · ${data.lastDeploy.author}` : ''}</span>
            <a href="/ko/" target="_blank" rel="noreferrer" className="dg-round is-ghost" aria-label="사이트에서 확인">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M13.5 8A5.5 5.5 0 1 1 11.8 4M13.5 2.5V5.5H10.5" /></svg>
            </a>
          </div>
        </section>

        {/* ── 큰 숫자 카드 ── */}
        <section className="ag-card dg-big">
          <div className="ag-card-head">
            <div>
              <div className="ag-card-sub">이번 달 방문자</div>
              <b className="dg-big-num">{fmt(monthNum)}<small>명</small></b>
              <div className="ag-card-sub">페이지뷰 {fmt(data.stats?.summary.monthViews ?? null)} · 오늘 {fmt(data.stats?.summary.todayViews ?? null)}</div>
            </div>
            <Link href="/admin/analytics" className="dg-round is-ghost" aria-label="방문자 통계 자세히">
              <IcChart />
            </Link>
          </div>
          <Spark values={(data.stats?.daily ?? []).map((d) => d.visitors)} />
          <div className="dg-spark-axis"><span>30일 전</span><span>오늘</span></div>
        </section>

        {/* ── 작은 타일 두 개 ── */}
        <Link href="/admin/notices" className="ag-card dg-mini">
          <span className="dg-mini-k">공지</span>
          <b>{fmt(noticeNum)}<small>건</small></b>
          <span className="dg-mini-v">{data.latestNotice?.title || '최근 공지 없음'}</span>
        </Link>
        <Link href="/admin/products" className="ag-card dg-mini">
          <span className="dg-mini-k">제품 · 자료</span>
          <b>{fmt(productNum)}<small>종</small></b>
          <span className="dg-mini-v">자료 {fmt(data.resourceCount)}개 · 계정 {fmt(data.staffCount)}명</span>
        </Link>

        {/* ── LIVE 카드 ── */}
        <a href="/ko/" target="_blank" rel="noreferrer" className="ag-card dg-live">
          <span className="dg-live-tag">LIVE</span>
          <span className="dg-live-orb" aria-hidden="true" />
          <span className="dg-live-text">
            <b>njfashion.co.kr</b>
            <span>공개 사이트 운영 중 · 새 창에서 보기 ↗</span>
          </span>
        </a>
      </div>
    </div>
  );
}
