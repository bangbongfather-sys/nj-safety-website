import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import AdminShell from '@/components/admin/AdminShell';
// 관리자 유리 테마 — 관리자 화면에서만 불러온다. 공개 사이트에는 영향 없음.
import './admin-glass.css';
// 리퀴드 글래스 — 위 파일을 덮는다. 기본 다크, 기기가 밝은 모드면 라이트.
import './liquid-glass.css';

export const metadata: Metadata = {
  title: 'NJ SAFETY · Admin',
  robots: { index: false, follow: false },
};

/**
 * 화면 끝까지 그린다(viewport-fit=cover). 아이폰 듀오를 가로로 펼치면
 * 오른쪽에 세로 상태 표시줄이 생기는데, 기본값으로는 브라우저가 그 자리를
 * 피해서 그리고 남은 칸을 검정으로 채워 화면이 잘려 보였다. 배경은 끝까지
 * 깔고, 글자·버튼만 기기가 알려주는 안전 영역(env(safe-area-inset-*))만큼
 * 안쪽에 둔다 — admin-glass.css 의 --sa-* 변수.
 * 페이지 편집기는 실제 사이트와 똑같이 보여야 해서 각 편집기 layout 에서
 * 기본값(auto)으로 되돌린다.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // 상태 표시줄 색도 기기 모드를 따라간다.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e4e6e9' },
    { media: '(prefers-color-scheme: dark)', color: '#1c1815' },
  ],
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
