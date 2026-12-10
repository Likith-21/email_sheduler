import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getErrorMessage } from '../api/client';
import { emailsApi } from '../api/endpoints';
import { useSendersInfo } from '../hooks/useEmails';
import { formatDateTime, formatDuration, toLocalInputValue } from '../utils/format';
import { parseLeads, type ParsedLeads } from '../utils/csv';
import { FileDropzone } from './FileDropzone';
import { Button } from './ui/Button';
import { Field, Input, Textarea } from './ui/Field';
import { Modal } from './ui/Modal';
import { useToast } from './ui/Toast';

interface ComposeModalProps {
  open: boolean;
  onClose: () => void;
}

type FormErrors = Partial<Record<'subject' | 'body' | 'leads' | 'startTime' | 'delay' | 'limit', string>>;

const defaultStart = () => toLocalInputValue(new Date(Date.now() + 2 * 60_000));

export function ComposeModal({ open, onClose }: ComposeModalProps) {
  const toast = useToast();
  const qc = useQueryClient();
  const senders = useSendersInfo();

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [leads, setLeads] = useState<ParsedLeads | null>(null);
  const [startTime, setStartTime] = useState(defaultStart);
  const [delaySeconds, setDelaySeconds] = useState('2');
  const [hourlyLimit, setHourlyLimit] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  // One key per form session: a double click / retry can never create two batches.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  // Reset to a fresh form each time the modal opens.
  useEffect(() => {
    if (!open) return;
    setSubject('');
    setBody('');
    setFileName(null);
    setLeads(null);
    setStartTime(defaultStart());
    setDelaySeconds('2');
    setHourlyLimit('');
    setErrors({});
    setIdempotencyKey(crypto.randomUUID());
  }, [open]);

  const limitValue = hourlyLimit === '' ? (senders.data?.maxEmailsPerHourPerSender ?? 50) : Number(hourlyLimit);
  const delayValue = Number(delaySeconds);
  const count = leads?.emails.length ?? 0;
  const senderCount = senders.data?.senders.length ?? 1;

  const summary = useMemo(() => {
    if (count === 0 || !Number.isFinite(delayValue) || !Number.isFinite(limitValue) || limitValue < 1) return null;
    const start = new Date(startTime);
    if (Number.isNaN(start.getTime())) return null;
    const spanSeconds = (count - 1) * delayValue;
    const capacityPerHour = limitValue * senderCount;
    return {
      lastAt: new Date(start.getTime() + spanSeconds * 1000),
      span: formatDuration(spanSeconds),
      capacityPerHour,
      overflow: Math.max(0, count - capacityPerHour),
    };
  }, [count, delayValue, limitValue, senderCount, startTime]);

  const schedule = useMutation({
    mutationFn: emailsApi.schedule,
    onSuccess: (res) => {
      const skipped = res.skippedInvalid + res.skippedDuplicates;
      toast.success(
        `${res.scheduled} email${res.scheduled === 1 ? '' : 's'} scheduled${skipped ? ` (${skipped} invalid/duplicate skipped)` : ''}`,
      );
      void qc.invalidateQueries({ queryKey: ['emails'] });
      void qc.invalidateQueries({ queryKey: ['stats'] });
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  async function handleFile(file: File) {
    try {
      const parsed = parseLeads(await file.text());
      setFileName(file.name);
      setLeads(parsed);
      setErrors((e) => ({ ...e, leads: parsed.emails.length === 0 ? 'No email addresses found in this file' : undefined }));
    } catch {
      toast.error('Could not read that file');
    }
  }

  function validate(): FormErrors {
    const next: FormErrors = {};
    if (!subject.trim()) next.subject = 'Subject is required';
    if (!body.trim()) next.body = 'Body is required';
    if (count === 0) next.leads = 'Upload a file containing at least one email address';
    if (Number.isNaN(new Date(startTime).getTime())) next.startTime = 'Pick a valid start time';
    if (!Number.isFinite(delayValue) || delayValue < 0) next.delay = 'Enter 0 or more seconds';
    if (!Number.isInteger(limitValue) || limitValue < 1) next.limit = 'Enter a whole number of at least 1';
    return next;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0 || !leads) return;
    schedule.mutate({
      subject: subject.trim(),
      body: body.trim(),
      recipients: leads.emails,
      startTime: new Date(startTime).toISOString(),
      delaySeconds: delayValue,
      hourlyLimit: limitValue,
      idempotencyKey,
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Compose new email"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={schedule.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="compose-form" loading={schedule.isPending}>
            Schedule{count > 0 ? ` ${count} email${count === 1 ? '' : 's'}` : ''}
          </Button>
        </>
      }
    >
      <form id="compose-form" onSubmit={onSubmit} className="space-y-5" noValidate>
        <Field label="Subject" htmlFor="subject" error={errors.subject}>
          <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Quick question about your onboarding" invalid={!!errors.subject} />
        </Field>

        <Field label="Body" htmlFor="body" error={errors.body}>
          <Textarea id="body" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your email..." invalid={!!errors.body} />
        </Field>

        <Field label="Leads" htmlFor="leads-file" error={errors.leads}>
          <FileDropzone fileName={fileName} onFile={handleFile} />
          {leads && leads.emails.length > 0 && (
            <p className="mt-2 text-sm font-semibold text-brand-700">
              {leads.emails.length} email address{leads.emails.length === 1 ? '' : 'es'} detected
              {leads.duplicates > 0 && <span className="font-normal text-muted"> ({leads.duplicates} duplicate{leads.duplicates === 1 ? '' : 's'} ignored)</span>}
            </p>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
          <Field label="Start time" htmlFor="start" error={errors.startTime}>
            <Input id="start" type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} invalid={!!errors.startTime} />
          </Field>
          </div>
          <Field label="Delay between emails" htmlFor="delay" error={errors.delay} hint="seconds">
            <Input id="delay" type="number" min={0} step="any" value={delaySeconds} onChange={(e) => setDelaySeconds(e.target.value)} invalid={!!errors.delay} />
          </Field>
          <Field label="Hourly limit" htmlFor="limit" error={errors.limit} hint="emails / hour / sender">
            <Input
              id="limit"
              type="number"
              min={1}
              value={hourlyLimit}
              placeholder={String(senders.data?.maxEmailsPerHourPerSender ?? 50)}
              onChange={(e) => setHourlyLimit(e.target.value)}
              invalid={!!errors.limit}
            />
          </Field>
        </div>

        {summary && (
          <div className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900">
            <p>
              Emails go out over <strong>{summary.span}</strong>; the last one is due{' '}
              <strong>{formatDateTime(summary.lastAt.toISOString())}</strong>.
            </p>
            {summary.overflow > 0 && (
              <p className="mt-1 text-brand-900/80">
                Capacity is {summary.capacityPerHour}/hour ({limitValue} × {senderCount} sender{senderCount === 1 ? '' : 's'}). The other{' '}
                {summary.overflow} are queued, not dropped, and roll into the following hours automatically.
              </p>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
