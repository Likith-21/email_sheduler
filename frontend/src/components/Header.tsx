import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import type { User } from '../types';

interface HeaderProps {
  user: User;
  onLogout: () => void;
  loggingOut: boolean;
}

export function Header({ user, onLogout, loggingOut }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-900 text-brand-100">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
          </span>
          <span className="text-base font-bold tracking-tight">Scheduler</span>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden text-right leading-tight sm:block">
            <p className="text-sm font-semibold">{user.name}</p>
            <p className="text-xs text-muted">{user.email}</p>
          </div>
          <Avatar name={user.name} src={user.avatarUrl} />
          <Button variant="secondary" size="sm" onClick={onLogout} loading={loggingOut}>
            Logout
          </Button>
        </div>
      </div>
    </header>
  );
}
