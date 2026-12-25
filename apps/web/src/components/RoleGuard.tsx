import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { GlassPanel } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { roleHomePath, useAuth } from '../lib/auth-context.js';

export function RoleGuard({
  children,
  allowedRoles,
  returnTo,
}: {
  children: ReactNode;
  allowedRoles: UserRole[];
  returnTo?: string;
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在驗證您的身分…</GlassPanel>
      </main>
    );
  }

  if (!user) {
    const destination = encodeURIComponent(returnTo ?? `${location.pathname}${location.search}`);
    return <Navigate to={`/login?returnTo=${destination}`} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  return <>{children}</>;
}
