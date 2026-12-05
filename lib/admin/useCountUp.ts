'use client';

/**
 * 숫자를 0(또는 이전 값)에서 목표값까지 부드럽게 올려 준다 — 레퍼런스
 * 대시보드에서 게이지·원형 그래프 숫자가 차오르는 움직임.
 *
 * - 값이 바뀌면(새로고침 등) 지금 보이는 값에서 새 값으로 이어 간다.
 * - 기기에서 '동작 줄이기'를 켰으면 움직이지 않고 바로 목표값을 준다.
 * - null 이면 null 을 그대로 돌려준다(아직 못 불러온 값은 '—' 표시).
 */

import { useEffect, useRef, useState } from 'react';

function reduced(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** 끝으로 갈수록 천천히 — 차오르다 멈추는 느낌. */
function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function useCountUp(target: number | null, duration = 1100): number | null {
  const [value, setValue] = useState<number | null>(target == null ? null : 0);
  const shown = useRef(0);

  useEffect(() => {
    if (target == null) {
      setValue(null);
      return;
    }
    if (reduced()) {
      shown.current = target;
      setValue(target);
      return;
    }
    const from = shown.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const v = from + (target - from) * easeOutCubic(t);
      shown.current = v;
      setValue(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}
