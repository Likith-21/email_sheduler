import type { EmailStatus } from '../../types';

const styles: Record<EmailStatus, string> = {
  scheduled: 'bg-amber-100 text-amber-800',
  processing: 'bg-sky-100 text-sky-800',
  sent: 'bg-brand-100 text-brand-700',
  failed: 'bg-red-100 text-red-700',
};

export function StatusBadge({ status }: { status: EmailStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${styles[status]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}
