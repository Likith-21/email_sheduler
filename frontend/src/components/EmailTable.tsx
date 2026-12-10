import { DataTable, type Column } from './ui/DataTable';
import { EmptyState } from './ui/EmptyState';
import { Pagination } from './ui/Pagination';
import { StatusBadge } from './ui/Badge';
import type { EmailItem, Tab } from '../types';
import { formatDateTime } from '../utils/format';
import type { ReactNode } from 'react';

const base: Column<EmailItem>[] = [
  { header: 'Email', cell: (e) => <span className="font-semibold">{e.toEmail}</span> },
  { header: 'Subject', cell: (e) => <span className="line-clamp-1 max-w-xs text-ink/80">{e.subject}</span> },
];

const columnsByTab: Record<Tab, Column<EmailItem>[]> = {
  scheduled: [
    ...base,
    { header: 'Scheduled time', cell: (e) => <span className="tabular-nums text-muted">{formatDateTime(e.scheduledAt)}</span> },
    { header: 'Status', cell: (e) => <StatusBadge status={e.status} /> },
  ],
  sent: [
    ...base,
    { header: 'Sent time', cell: (e) => <span className="tabular-nums text-muted">{formatDateTime(e.sentAt)}</span> },
    {
      header: 'Status',
      cell: (e) => (
        <div className="flex items-center gap-3">
          <StatusBadge status={e.status} />
          {e.previewUrl && (
            <a href={e.previewUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-brand-700 underline-offset-2 hover:underline">
              Preview
            </a>
          )}
          {e.status === 'failed' && e.error && <span className="line-clamp-1 max-w-[12rem] text-xs text-red-600" title={e.error}>{e.error}</span>}
        </div>
      ),
    },
  ],
};

interface EmailTableProps {
  tab: Tab;
  rows: EmailItem[];
  total: number;
  page: number;
  limit: number;
  loading: boolean;
  error: string | null;
  searching: boolean;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  emptyAction?: ReactNode;
}

const emptyCopy: Record<Tab, { title: string; description: string }> = {
  scheduled: { title: 'No scheduled emails', description: 'Compose a campaign and your upcoming emails will show up here.' },
  sent: { title: 'No sent emails yet', description: 'Emails appear here once the scheduler has delivered them.' },
};

export function EmailTable({ tab, rows, total, page, limit, loading, error, searching, onPageChange, onRetry, emptyAction }: EmailTableProps) {
  const copy = searching
    ? { title: 'No matching emails', description: 'Try a different recipient, subject or keyword.' }
    : emptyCopy[tab];

  return (
    <>
      <DataTable
        columns={columnsByTab[tab]}
        rows={rows}
        rowKey={(e) => e.id}
        loading={loading}
        error={error}
        onRetry={onRetry}
        empty={<EmptyState title={copy.title} description={copy.description} action={searching ? undefined : emptyAction} />}
      />
      <Pagination page={page} limit={limit} total={total} onChange={onPageChange} />
    </>
  );
}
