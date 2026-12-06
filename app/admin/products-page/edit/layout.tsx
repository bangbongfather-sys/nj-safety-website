import type { ReactNode } from 'react';
import type { Viewport } from 'next';

/** 편집기는 실제 사이트와 같은 화면이어야 해서 관리자 쪽의 화면 끝까지
 *  그리기(viewport-fit=cover)를 기본값으로 되돌린다. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'auto',
};

export default function EditorLayout({ children }: { children: ReactNode }) {
  return children;
}
