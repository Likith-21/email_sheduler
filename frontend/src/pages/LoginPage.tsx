import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';

const errorCopy: Record<string, string> = {
  invalid_state: 'Your login session expired. Please try again.',
  access_denied: 'Google sign-in was cancelled.',
};

export function LoginPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const error = params.get('error');

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <main className="flex min-h-full items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <span className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-900 text-brand-100">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="m3 7 9 6 9-6" />
          </svg>
        </span>
        <h1 className="text-2xl font-bold tracking-tight">Email Scheduler</h1>
        <p className="mt-1.5 text-sm text-muted">Schedule outreach at scale. Sign in to manage your campaigns.</p>

        {error && (
          <p className="mt-5 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {errorCopy[error] ?? 'Sign-in failed. Please try again.'}
          </p>
        )}

        <Button
          variant="secondary"
          className="mt-6 w-full"
          onClick={() => {
            window.location.href = '/api/auth/google';
          }}
        >
          <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden>
            <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3A12 12 0 1 1 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7A20 20 0 1 0 44 24c0-1.3-.1-2.7-.4-3.9z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8A12 12 0 0 1 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7A20 20 0 0 0 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A12 12 0 0 1 12.7 28l-6.5 5A20 20 0 0 0 24 44z" />
            <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z" />
          </svg>
          Continue with Google
        </Button>
        <Button
          variant="secondary"
          className="mt-3 w-full"
          onClick={async () => {
            const response = await fetch('/api/auth/dev-login', {
              method: 'POST',
              credentials: 'include',
            });
            if (response.ok) {
              window.location.href = '/dashboard';
            }
          }}
        >
          Continue with Demo Account
        </Button>
      </div>
    </main>
  );
}
