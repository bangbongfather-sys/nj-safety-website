'use client';

/**
 * 방문자 통계 (2026-12 재디자인).
 *
 * 시안 A(리포트형) + B(코치형)를 섞고 C 의 "어디서 왔나"를 더했다.
 *   1행  숫자 4개 — 오늘 / 이번 달(이대로면 몇 명) / 지난 7일(▲▼) / 누적
 *   2행  방문 추이 그래프 | 월 목표 게이지 + 이번 주 할 일(체크)
 *   3행  요일별 평균 · 어디서 왔나 · 많이 본 페이지 · 휴대폰·PC
 *   4행  날짜별 표 (접어 둠)
 *
 * 할 일은 lib/admin/strategy 가 통계 숫자로 만든다. 월 목표와 체크
 * 상태는 서버(admin_settings)에 둬서 직원 모두가 같은 화면을 본다.
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAdmin } from '@/components/admin/AdminContext';
import { useCountUp } from '@/lib/admin/useCountUp';
import {
  buildStrategies, isoWeek, pageLabel, SOURCE_LABEL, DEVICE_LABEL, WEEKDAY,
  type Breakdown, type Daily, type Strategy,
} from '@/lib/admin/strategy';
import './analytics.css';

type MonthlyRow = { month: string; views: number; visitors: number };
type Summary = { todayViews: number; todayVisitors: number; monthViews: number; monthVisitors: number; totalViews: number };
type Payload = {
  ok?: boolean; error?: string; today?: string;
  summary?: Summary; daily?: Daily[]; monthly?: MonthlyRow[]; breakdown?: Breakdown;
};

const RANGES = [14, 30, 90];
const fmt = (n: number | null | undefined) => (n == null ? '—' : Math.round(n).toLocaleString('ko-KR'));

function dayLabel(iso: string, withWd = true): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const base = `${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
  return withWd ? `${base} (${WEEKDAY[d.getUTCDay()]})` : base;
}
function monthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  return `${y}년 ${Number(m)}월`;
}
function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const TAG_LABEL: Record<Strategy['tag'], string> = { warn: '주의', chance: '해볼 만함', good: '좋음', info: '참고' };

export default function AnalyticsPage() {
  const { state } = useAdmin();
  const pat = state.status === 'authenticated' ? state.pat : '';
  const auth = useMemo(() => ({ Authorization: `token ${pat}` }), [pat]);

  const [days, setDays] = useState(30);
  const [tab, setTab] = useState<'daily' | 'monthly'>('daily');
  const [data, setData] = useState<Payload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [monthInq, setMonthInq] = useState<number | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  const [goal, setGoal] = useState<number | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [planErr, setPlanErr] = useState<string | null>(null);
  const [editGoal, setEditGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!pat) return;
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch(`/api/admin/stats?days=${days}&months=12`, { headers: auth });
      const p = (await r.json().catch(() => ({}))) as Payload;
      if (!r.ok || !p.ok || !p.summary) throw new Error(p.error || `요청 실패 (${r.status})`);
      setData(p);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [pat, days, auth]);
  useEffect(() => { void load(); }, [load]);

  // 이번 달 문의 수 — '방문 대비 문의' 할 일에 쓴다.
  useEffect(() => {
    if (!pat || !data?.today) return;
    const ym = data.today.slice(0, 7);
    void (async () => {
      try {
        const r = await fetch('/api/admin/inquiries', { headers: auth });
        const p = (await r.json()) as { items?: { receivedAt?: string }[] };
        if (Array.isArray(p.items)) setMonthInq(p.items.filter((i) => (i.receivedAt ?? '').slice(0, 7) === ym).length);
      } catch { /* 모르면 그 할 일만 빠진다 */ }
    })();
  }, [pat, auth, data?.today]);

  // 제품 페이지 이름 — '많이 본 페이지'에서 slug 대신 제품명을 보이게.
  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch('/products-index.json');
        const p = (await r.json()) as { products?: { slug: string; name: string }[] };
        setNames(Object.fromEntries((p.products ?? []).map((x) => [x.slug, x.name.replace(/\s+/g, ' ').trim()])));
      } catch { /* 이름 없이 slug 로 */ }
    })();
  }, []);

  const today = data?.today ?? '';
  const month = today.slice(0, 7);
  const week = today ? isoWeek(today) : '';

  // 월 목표 · 이번 주 체크
  useEffect(() => {
    if (!pat || !month || !week) return;
    void (async () => {
      try {
        const r = await fetch(`/api/admin/analytics/plan?month=${month}&week=${week}`, { headers: auth });
        const p = (await r.json()) as { ok?: boolean; goal?: number | null; done?: string[] };
        if (p.ok) { setGoal(p.goal ?? null); setDone(p.done ?? []); }
      } catch { /* 저장된 값 없이 시작 */ }
    })();
  }, [pat, auth, month, week]);

  const s = data?.summary;
  const daily = data?.daily ?? [];
  const monthly = data?.monthly ?? [];
  const bd = data?.breakdown ?? null;

  /* ── 파생 값 ── */
  const dayOfMonth = today ? Number(today.slice(8, 10)) : 0;
  const pace = s && dayOfMonth ? Math.round((s.monthVisitors / dayOfMonth) * daysInMonth(month)) : null;
  const v7 = daily.slice(-7).reduce((a, d) => a + d.visitors, 0);
  const p7 = daily.slice(-14, -7).reduce((a, d) => a + d.visitors, 0);
  const trend = daily.length >= 14 && p7 > 0 ? Math.round(((v7 - p7) / p7) * 100) : null;

  const prevMonthVisitors = useMemo(() => {
    if (!month) return null;
    const [y, m] = month.split('-').map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    return monthly.find((r) => r.month === prev)?.visitors ?? null;
  }, [monthly, month]);
  const suggested = useMemo(() => {
    const base = prevMonthVisitors && prevMonthVisitors > 0 ? prevMonthVisitors * 1.1 : (pace ?? 0) * 1.1;
    return Math.max(10, Math.ceil(base / 10) * 10);
  }, [prevMonthVisitors, pace]);
  const shownGoal = goal ?? suggested;

  const strategies = useMemo(
    () => (data?.summary
      ? buildStrategies({ daily, breakdown: bd, monthInquiries: monthInq, monthVisitors: data.summary.monthVisitors, today })
      : []),
    [data, daily, bd, monthInq, today],
  );
  const todo = strategies.filter((x) => x.action).slice(0, 4);
  const rest = strategies.filter((x) => !todo.includes(x));

  const byWd = useMemo(() => {
    const sums = Array(7).fill(0), cnt = Array(7).fill(0);
    daily.forEach((d) => { const w = new Date(`${d.day}T00:00:00Z`).getUTCDay(); sums[w] += d.visitors; cnt[w] += 1; });
    return sums.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
  }, [daily]);
  const bestWd = byWd.some((v) => v > 0) ? byWd.indexOf(Math.max(...byWd)) : -1;

  /* ── 숫자 차오름 ── */
  const nToday = useCountUp(s ? s.todayVisitors : null);
  const nMonth = useCountUp(s ? s.monthVisitors : null);
  const nWeek = useCountUp(daily.length ? v7 : null);
  const nTotal = useCountUp(s ? s.totalViews : null, 1300);
  const ringP = useCountUp(s ? Math.min(1, s.monthVisitors / shownGoal) : null, 1300);

  /* ── 저장 ── */
  async function saveGoal(value: number) {
    setPlanErr(null);
    try {
      const r = await fetch('/api/admin/analytics/plan', {
        method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, goal: value }),
      });
      const p = (await r.json()) as { ok?: boolean; goal?: number; error?: string };
      if (!p.ok) throw new Error(p.error || '저장하지 못했습니다');
      setGoal(p.goal ?? value);
      setEditGoal(false);
    } catch (e: unknown) {
      setPlanErr(e instanceof Error ? e.message : '저장하지 못했습니다');
    }
  }
  async function toggleDone(id: string) {
    const next = done.includes(id) ? done.filter((x) => x !== id) : [...done, id];
    setDone(next); // 먼저 보여 주고 저장
    try {
      const r = await fetch('/api/admin/analytics/plan', {
        method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, done: next }),
      });
      const p = (await r.json()) as { ok?: boolean };
      if (!p.ok) throw new Error();
    } catch {
      setDone(done);
      setPlanErr('체크를 저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    }
  }

  /* ── 그래프 행 ── */
  const rows = tab === 'daily'
    ? daily.map((d) => ({ key: d.day, label: dayLabel(d.day), short: dayLabel(d.day, false), views: d.views, visitors: d.visitors }))
    : monthly.map((m) => ({ key: m.month, label: monthLabel(m.month), short: `${Number(m.month.slice(5))}월`, views: m.views, visitors: m.visitors }));

  const doneCount = todo.filter((t) => done.includes(t.id)).length;

  return (
    <div className="admin-page an2">
      <header className="an2-head">
        <div>
          <span className="an2-eyebrow">Analytics</span>
          <h1>방문자 통계</h1>
        </div>
        <div className="an2-seg" role="tablist" aria-label="기간">
          {RANGES.map((d) => (
            <button key={d} type="button" role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>
              {d}일
            </button>
          ))}
          <button type="button" className="an2-refresh" onClick={() => void load()} disabled={loading} aria-label="새로고침">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M13.5 8A5.5 5.5 0 1 1 11.8 4M13.5 2.5V5.5H10.5" /></svg>
          </button>
        </div>
      </header>

      {err ? <div className="admin-error">불러오지 못했습니다 — {err}</div> : null}

      {/* ── 1행: 숫자 ── */}
      <div className="an2-kpis">
        <div className="an2-kpi">
          <span className="k">오늘 방문자</span>
          <b>{fmt(nToday)}<small>명</small></b>
          <span className="d">페이지뷰 {fmt(s?.todayViews)}</span>
        </div>
        <div className="an2-kpi">
          <span className="k">이번 달 방문자</span>
          <b>{fmt(nMonth)}<small>명</small></b>
          <span className="d">{pace != null ? `이대로면 월말 ${fmt(pace)}명` : '—'}</span>
        </div>
        <div className="an2-kpi">
          <span className="k">지난 7일</span>
          <b>{fmt(nWeek)}<small>명</small></b>
          <span className={`d${trend != null && trend > 0 ? ' up' : ''}`}>
            {trend == null ? '비교할 이전 주 없음' : `${trend >= 0 ? '▲' : '▼'} ${Math.abs(trend)}% 지난주 대비`}
          </span>
        </div>
        <div className="an2-kpi">
          <span className="k">누적 페이지뷰</span>
          <b>{fmt(nTotal)}</b>
          <span className="d">집계 시작 이후</span>
        </div>
      </div>

      {/* ── 2행: (추이 + 네 카드) | 목표 + 할 일 ── */}
      <div className="an2-main">
        <div className="an2-left">
        <section className="an2-card an2-trend">
          <div className="an2-card-head">
            <div>
              <h2>방문 추이</h2>
              <span className="an2-sub">막대 = 페이지뷰 · 선 = 방문자</span>
            </div>
            <div className="an2-seg is-small" role="tablist" aria-label="단위">
              <button type="button" role="tab" aria-selected={tab === 'daily'} className={tab === 'daily' ? 'on' : ''} onClick={() => setTab('daily')}>일별</button>
              <button type="button" role="tab" aria-selected={tab === 'monthly'} className={tab === 'monthly' ? 'on' : ''} onClick={() => setTab('monthly')}>월별</button>
            </div>
          </div>
          {rows.length && rows.some((r) => r.views > 0) ? (
            <TrendChart rows={rows} hover={hover} onHover={setHover} />
          ) : (
            <p className="an2-empty">{loading ? '불러오는 중…' : '아직 기록된 방문이 없습니다.'}</p>
          )}
        </section>
        {/* 요일 · 유입 · 페이지 · 기기 */}
      <div className="an2-quad">
        <section className="an2-card">
          <h2>요일별 평균 방문자</h2>
          <span className="an2-sub">최근 {days}일</span>
          <div className="an2-week">
            {WEEKDAY.map((w, i) => {
              const max = Math.max(...byWd, 1);
              return (
                <div key={w} className={i === bestWd ? 'is-best' : ''}>
                  <span className="v">{byWd[i] ? byWd[i].toFixed(1) : ''}</span>
                  <i style={{ height: `${Math.max(4, (byWd[i] / max) * 100)}%` }} />
                  <span>{w}</span>
                </div>
              );
            })}
          </div>
        </section>
        <BreakdownCard title="어디서 왔나" sub="유입 경로 · 처음 들어온 순간만" rows={bd?.sources ?? []} label={(k) => SOURCE_LABEL[k] ?? k} since={bd?.since ?? null} unit="건" hot="naver_search" />
        <BreakdownCard title="많이 본 페이지" sub={`최근 ${days}일 · 페이지뷰`} rows={(bd?.pages ?? []).slice(0, 7)} label={(k) => pageLabel(k, names)} since={bd?.since ?? null} unit="회" />
        <BreakdownCard title="휴대폰 · PC" sub="방문자 한 명당 하루 한 번" rows={bd?.devices ?? []} label={(k) => DEVICE_LABEL[k] ?? k} since={bd?.since ?? null} unit="명" hot="mobile" />
      </div>
        </div>

        <div className="an2-side">
          <section className="an2-card an2-goal">
            <Ring p={ringP ?? 0} pace={pace != null ? Math.min(1, pace / shownGoal) : 0} />
            <div className="an2-goal-text">
              <span className="an2-sub">{month ? `${Number(month.slice(5))}월 목표` : '이번 달 목표'}{goal == null ? ' (제안값)' : ''}</span>
              {editGoal ? (
                <form className="an2-goal-form" onSubmit={(e) => { e.preventDefault(); const v = Number(goalDraft); if (v > 0) void saveGoal(v); }}>
                  <input id="an2-goal-input" type="number" min={1} inputMode="numeric" value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} aria-label="목표 방문자 수" />
                  <span>명</span>
                  <button type="submit" className="btn primary small">저장</button>
                  <button type="button" className="btn ghost small" onClick={() => setEditGoal(false)}>취소</button>
                </form>
              ) : (
                <b className="an2-goal-num">방문자 {fmt(shownGoal)}명</b>
              )}
              <p>
                {s && pace != null
                  ? `${dayOfMonth}일 동안 ${fmt(s.monthVisitors)}명. 이 속도면 월말 ${fmt(pace)}명${pace > shownGoal ? '으로 목표를 넘습니다.' : pace === shownGoal ? '으로 목표에 닿습니다.' : `, 목표까지 ${fmt(shownGoal - pace)}명 모자랍니다.`}`
                  : '이번 달 숫자를 불러오는 중입니다.'}
              </p>
              {!editGoal ? (
                <div className="an2-goal-actions">
                  {goal == null ? (
                    <button type="button" className="btn primary small" onClick={() => void saveGoal(suggested)}>이 목표로 정하기</button>
                  ) : null}
                  <button type="button" className="btn ghost small" onClick={() => { setGoalDraft(String(shownGoal)); setEditGoal(true); }}>
                    {goal == null ? '직접 정하기' : '목표 바꾸기'}
                  </button>
                </div>
              ) : null}
              {goal == null && prevMonthVisitors ? <span className="an2-hint">제안값 = 지난달 {fmt(prevMonthVisitors)}명 + 10%</span> : null}
            </div>
          </section>

          <section className="an2-card an2-todo">
            <div className="an2-card-head">
              <div>
                <h2>이번 주 할 일</h2>
                <span className="an2-sub">통계로 고른 순서 · 끝내면 체크</span>
              </div>
              {todo.length ? <span className="an2-count">{doneCount}/{todo.length}</span> : null}
            </div>
            {planErr ? <p className="an2-err">{planErr}</p> : null}
            <ul className="an2-todo-list">
              {todo.map((t) => {
                const isDone = done.includes(t.id);
                return (
                  <li key={t.id} className={isDone ? 'is-done' : ''}>
                    <button type="button" className="an2-check" aria-pressed={isDone} aria-label={isDone ? '끝냄 표시 지우기' : '끝냄으로 표시'} onClick={() => void toggleDone(t.id)}>
                      {isDone ? '✓' : ''}
                    </button>
                    <div className="an2-todo-body">
                      <div className="an2-todo-top">
                        <b>{t.title}</b>
                        {t.effect ? <span className="an2-eff">{t.effect}</span> : null}
                      </div>
                      <p>{t.body}</p>
                      <div className="an2-todo-foot">
                        <span className="an2-why">근거 · {t.why}</span>
                        {t.action ? (
                          t.action.external ? (
                            <a href={t.action.href} target="_blank" rel="noreferrer" className="an2-go">{t.action.label} ↗</a>
                          ) : (
                            <Link href={t.action.href} className="an2-go">{t.action.label} →</Link>
                          )
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {rest.length ? (
              <>
                <button type="button" className="an2-more" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? '접기' : `알아낸 것 ${rest.length}개 더 보기`}
                </button>
                {showAll ? (
                  <ul className="an2-feed">
                    {rest.map((x) => (
                      <li key={x.id} className={`is-${x.tag}`}>
                        <span className="an2-tag">{TAG_LABEL[x.tag]}</span>
                        <b>{x.title}</b>
                        <p>{x.body}</p>
                        <span className="an2-why">근거 · {x.why}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : null}
          </section>
        </div>
      </div>

      {/* ── 4행: 표 ── */}
      <details className="an2-card an2-table">
        <summary>날짜별 숫자 표로 보기</summary>
        <div className="an2-table-wrap">
          <table>
            <thead><tr><th>{tab === 'daily' ? '날짜' : '월'}</th><th>방문자</th><th>페이지뷰</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((r) => (
                <tr key={r.key}><td>{r.label}</td><td>{fmt(r.visitors)}</td><td>{fmt(r.views)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="an2-hint">
          방문자는 같은 사람이 하루에 여러 번 들어와도 1로, 페이지뷰는 페이지를 열 때마다 셉니다.
          검색엔진 크롤러와 관리자 접속은 빼고, 한국 시간 기준입니다.
        </p>
      </details>
    </div>
  );
}

/* ── 월 목표 링: 진한 주황 = 지금까지, 옅은 주황 = 이 속도면 월말 ── */
function Ring({ p, pace }: { p: number; pace: number }) {
  const r = 58, c = 2 * Math.PI * r;
  return (
    <svg className="an2-ring" viewBox="0 0 140 140" role="img" aria-label={`목표 달성 ${Math.round(p * 100)}%`}>
      <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="11" />
      <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(217,114,46,.3)" strokeWidth="11" strokeLinecap="round"
        strokeDasharray={`${c * pace} ${c}`} transform="rotate(-90 70 70)" />
      <circle cx="70" cy="70" r={r} fill="none" stroke="#d9722e" strokeWidth="11" strokeLinecap="round"
        strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 70 70)" />
      <text x="70" y="70" textAnchor="middle" className="an2-ring-num">{Math.round(p * 100)}%</text>
      <text x="70" y="90" textAnchor="middle" className="an2-ring-sub">달성</text>
    </svg>
  );
}

/* ── 추이 그래프: 마우스를 올린 날은 주황 막대 + 말풍선 ── */
type TRow = { key: string; label: string; short: string; views: number; visitors: number };
function TrendChart({ rows, hover, onHover }: { rows: TRow[]; hover: number | null; onHover: (i: number | null) => void }) {
  const W = 900, H = 280, L = 40, R = 10, T = 14, B = 30;
  const iw = W - L - R, ih = H - T - B;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.views, r.visitors)));
  const step = Math.max(1, Math.ceil(max / 4));
  const top = step * 4;
  const bw = iw / rows.length;
  const x = (i: number) => L + bw * i;
  const y = (v: number) => T + ih - (v / top) * ih;
  const every = Math.ceil(rows.length / 10);
  const line = rows.map((r, i) => `${(x(i) + bw / 2).toFixed(1)},${y(r.visitors).toFixed(1)}`).join(' ');
  const h = hover != null ? rows[hover] : null;
  return (
    <div className="an2-chart" onMouseLeave={() => onHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`방문 추이 · ${rows.length}개 구간`}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(step * k)} y2={y(step * k)} className="stat-grid" />
            <text x={L - 8} y={y(step * k) + 4} textAnchor="end" className="an2-axis">{(step * k).toLocaleString('ko-KR')}</text>
          </g>
        ))}
        {rows.map((r, i) => (
          <rect key={r.key} className={`stat-bar${hover === i ? ' is-hot' : ''}`} x={x(i) + bw * 0.2} width={Math.max(1, bw * 0.6)}
            y={y(r.views)} height={Math.max(0, y(0) - y(r.views))} rx={2} />
        ))}
        <polyline className="stat-line" points={line} />
        {rows.map((r, i) => (
          <circle key={r.key} cx={x(i) + bw / 2} cy={y(r.visitors)} r={hover === i ? 4.5 : 2.4} className="an2-dot" />
        ))}
        {rows.map((r, i) => (i % every === 0 ? (
          <text key={r.key} x={x(i) + bw / 2} y={H - 9} textAnchor="middle" className="an2-axis">{r.short}</text>
        ) : null))}
        {/* 마우스 받는 투명 칸 — 막대가 낮아도 그 날을 쉽게 고를 수 있게 */}
        {rows.map((r, i) => (
          <rect key={`hit-${r.key}`} x={x(i)} y={T} width={bw} height={ih} fill="transparent"
            onMouseEnter={() => onHover(i)} onTouchStart={() => onHover(i)} />
        ))}
      </svg>
      {h ? (
        <div className="an2-tip" style={{ left: `${(((x(hover!) + bw / 2) / W) * 100).toFixed(2)}%` }}>
          <b>{h.label}</b> · 방문자 {h.visitors.toLocaleString('ko-KR')} · 페이지뷰 {h.views.toLocaleString('ko-KR')}
        </div>
      ) : null}
      <div className="an2-legend"><span><i className="bar" />페이지뷰</span><span><i className="line" />방문자</span></div>
    </div>
  );
}

/* ── 유입·페이지·기기 카드 ── */
function BreakdownCard({ title, sub, rows, label, since, unit, hot }: {
  title: string; sub: string; rows: { key: string; n: number }[];
  label: (k: string) => string; since: string | null; unit: string; hot?: string;
}) {
  const total = rows.reduce((a, r) => a + r.n, 0);
  return (
    <section className="an2-card">
      <h2>{title}</h2>
      <span className="an2-sub">{sub}</span>
      {total === 0 ? (
        <p className="an2-pending">
          {since ? `${dayLabel(since, false)}부터 기록 중이에요. 방문이 쌓이면 여기에 나타납니다.` : '방금 기록을 시작했어요. 방문이 쌓이면 여기에 나타납니다.'}
        </p>
      ) : (
        <ul className="an2-bars">
          {rows.map((r) => {
            const p = Math.round((r.n / total) * 100);
            return (
              <li key={r.key} className={r.key === hot ? 'is-hot' : ''}>
                <span className="l" title={label(r.key)}>{label(r.key)}</span>
                <span className="b"><i style={{ width: `${Math.max(2, p)}%` }} /></span>
                <span className="v">{p}%<small>{r.n.toLocaleString('ko-KR')}{unit}</small></span>
              </li>
            );
          })}
        </ul>
      )}
      {total > 0 && total < 30 ? <p className="an2-hint">아직 {total}{unit} — 30{unit}쯤 쌓이면 비율이 안정됩니다.</p> : null}
    </section>
  );
}
