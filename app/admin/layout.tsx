import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import AdminShell from '@/components/admin/AdminShell';
// 관리자 유리 테마 — 관리자 화면에서만 불러온다. 공개 사이트에는 영향 없음.
import './admin-glass.css';

export const metadata: Metadata = {
  title: 'NJ SAFETY · Admin',
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
