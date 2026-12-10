import type { ReactNode } from 'react';
import { Button } from './Button';
import { Spinner } from './Spinner';

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty: ReactNode;
}

/** Generic table with built-in loading skeleton, error and empty states. */
export function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, empty }: DataTableProps<T>) {
  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <p className="text-sm font-semibold text-red-600">{error}</p>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  if (!loading && rows.length === 0) return <>{empty}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
            {columns.map((c) => (
              <th key={c.header} className={`px-5 py-3 font-semibold ${c.className ?? ''}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-b border-line/60" aria-hidden>
                  {columns.map((c) => (
                    <td key={c.header} className="px-5 py-4">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-line" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr key={rowKey(row)} className="border-b border-line/60 transition-colors last:border-0 hover:bg-canvas/60">
                  {columns.map((c) => (
                    <td key={c.header} className={`px-5 py-3.5 ${c.className ?? ''}`}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {loading && rows.length === 0 && (
        <div className="flex justify-center py-3 text-muted">
          <Spinner />
        </div>
      )}
    </div>
  );
}
