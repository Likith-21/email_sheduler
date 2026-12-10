import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { getErrorMessage } from '../api/client';
import { ComposeModal } from '../components/ComposeModal';
import { EmailTable } from '../components/EmailTable';
import { Header } from '../components/Header';
import { SlackConnect } from '../components/SlackConnect';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Field';
import { Spinner } from '../components/ui/Spinner';
import { Tabs } from '../components/ui/Tabs';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../hooks/useAuth';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useEmailList, useEmailStats } from '../hooks/useEmails';
import type { Tab } from '../types';

const PAGE_SIZE = 15;

export function DashboardPage() {
  const { user, loading, logout } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState<Tab>('scheduled');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [composeOpen, setComposeOpen] = useState(false);
  const q = useDebouncedValue(search, 300);

  const list = useEmailList({ tab, q, page, limit: PAGE_SIZE });
  const stats = useEmailStats();

  // Back from Slack's OAuth redirect: ?slack=connected | error
  useEffect(() => {
    const slack = params.get('slack');
    if (!slack) return;
    if (slack === 'connected') {
      toast.success('Slack connected. You will be alerted when a sender hits its hourly limit.');
      void qc.invalidateQueries({ queryKey: ['slack'] });
    } else {
      toast.error('Slack connection failed. Please try again.');
    }
    params.delete('slack');
    setParams(params, { replace: true });
  }, [params, setParams, toast, qc]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  const changeTab = (t: Tab) => {
    setTab(t);
    setPage(1);
  };

  return (
    <div className="min-h-full">
      <Header user={user} onLogout={() => logout.mutate()} loggingOut={logout.isPending} />

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Campaigns</h1>
            <p className="text-sm text-muted">Scheduled sends are persisted and survive server restarts.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SlackConnect />
            <a
              href="/admin/queues"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center rounded-lg border border-line bg-surface px-4 text-sm font-semibold hover:bg-canvas"
            >
              Queue monitor
            </a>
            <Button onClick={() => setComposeOpen(true)}>
              <span aria-hidden className="text-lg leading-none">+</span> Compose New Email
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            active={tab}
            onChange={changeTab}
            items={[
              { id: 'scheduled', label: 'Scheduled Emails', count: stats.data ? stats.data.scheduled + stats.data.processing : undefined },
              { id: 'sent', label: 'Sent Emails', count: stats.data ? stats.data.sent + stats.data.failed : undefined },
            ]}
          />
          <div className="w-full sm:w-72">
            <Input
              type="search"
              aria-label="Search emails"
              placeholder="Search recipient, subject or body"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <section className="overflow-hidden rounded-2xl border border-line bg-surface" aria-label={tab === 'scheduled' ? 'Scheduled emails' : 'Sent emails'}>
          <EmailTable
            tab={tab}
            rows={list.data?.items ?? []}
            total={list.data?.total ?? 0}
            page={page}
            limit={PAGE_SIZE}
            loading={list.isLoading}
            error={list.isError && !list.data ? getErrorMessage(list.error) : null}
            searching={q.trim().length > 0}
            onPageChange={setPage}
            onRetry={() => void list.refetch()}
            emptyAction={tab === 'scheduled' ? <Button onClick={() => setComposeOpen(true)}>Compose New Email</Button> : undefined}
          />
        </section>
      </main>

      <ComposeModal open={composeOpen} onClose={() => setComposeOpen(false)} />
    </div>
  );
}
