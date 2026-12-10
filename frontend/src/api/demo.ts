import type {
  EmailItem,
  EmailListResponse,
  EmailStats,
  ScheduleRequest,
  ScheduleResponse,
  SendersInfo,
  SlackStatus,
  Tab,
  User,
} from '../types';

const SESSION_KEY = 'reachinbox_demo_session';
const EMAILS_KEY = 'reachinbox_demo_emails';

export const demoUser: User = {
  id: 'demo-user',
  email: 'demo@reachinbox.local',
  name: 'Demo User',
  avatarUrl: null,
};

export function isDemoHost(): boolean {
  return window.location.hostname.endsWith('github.io');
}

export function demoLogin(): void {
  localStorage.setItem(SESSION_KEY, '1');
}

export function demoMe(): User | null {
  return localStorage.getItem(SESSION_KEY) === '1' ? demoUser : null;
}

export function demoLogout(): void {
  localStorage.removeItem(SESSION_KEY);
}

function readEmails(): EmailItem[] {
  const raw = localStorage.getItem(EMAILS_KEY);
  if (!raw) return [];
  return JSON.parse(raw) as EmailItem[];
}

function writeEmails(emails: EmailItem[]): void {
  localStorage.setItem(EMAILS_KEY, JSON.stringify(emails));
}

export function demoSenders(): SendersInfo {
  return {
    senders: [
      { id: 'demo-sender-1', email: 'demo-sender-1@ethereal.email' },
      { id: 'demo-sender-2', email: 'demo-sender-2@ethereal.email' },
      { id: 'demo-sender-3', email: 'demo-sender-3@ethereal.email' },
    ],
    maxEmailsPerHourPerSender: 50,
    minDelayBetweenEmailsMs: 2000,
  };
}

export function demoSchedule(body: ScheduleRequest): ScheduleResponse {
  const existing = readEmails();
  const uniqueRecipients = [...new Set(body.recipients.map((email) => email.trim().toLowerCase()).filter(Boolean))];
  const start = new Date(body.startTime).getTime();
  const senders = demoSenders().senders;

  for (let index = 0; index < uniqueRecipients.length; index += 1) {
    const scheduledAt = new Date(start + index * body.delaySeconds * 1000).toISOString();
    existing.push({
      id: crypto.randomUUID(),
      toEmail: uniqueRecipients[index],
      subject: body.subject,
      status: 'scheduled',
      scheduledAt,
      sentAt: null,
      senderEmail: senders[index % senders.length].email,
      previewUrl: null,
      error: null,
      attempts: 0,
    });
  }

  writeEmails(existing);
  return {
    batchId: crypto.randomUUID(),
    scheduled: uniqueRecipients.length,
    skippedInvalid: body.recipients.length - uniqueRecipients.length,
    skippedDuplicates: 0,
    alreadyExisted: false,
  };
}

export function refreshDemoStatuses(): void {
  const now = Date.now();
  const emails = readEmails();
  let changed = false;
  for (const email of emails) {
    if (email.status === 'scheduled' && new Date(email.scheduledAt).getTime() <= now) {
      email.status = 'sent';
      email.sentAt = new Date().toISOString();
      email.previewUrl = 'https://ethereal.email/';
      changed = true;
    }
  }
  if (changed) writeEmails(emails);
}

export function demoList(params: { tab: Tab; q: string; page: number; limit: number }): EmailListResponse {
  refreshDemoStatuses();
  const query = params.q.trim().toLowerCase();
  let emails = readEmails();
  if (params.tab === 'scheduled') {
    emails = emails.filter((email) => email.status === 'scheduled' || email.status === 'processing');
  } else {
    emails = emails.filter((email) => email.status === 'sent' || email.status === 'failed');
  }
  if (query) {
    emails = emails.filter((email) => email.toEmail.toLowerCase().includes(query) || email.subject.toLowerCase().includes(query));
  }
  emails.sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());

  const total = emails.length;
  const offset = (params.page - 1) * params.limit;
  return {
    items: emails.slice(offset, offset + params.limit),
    total,
    page: params.page,
    limit: params.limit,
    searchEngine: 'none',
  };
}

export function demoStats(): EmailStats {
  refreshDemoStatuses();
  const emails = readEmails();
  return {
    scheduled: emails.filter((email) => email.status === 'scheduled').length,
    processing: emails.filter((email) => email.status === 'processing').length,
    sent: emails.filter((email) => email.status === 'sent').length,
    failed: emails.filter((email) => email.status === 'failed').length,
  };
}

export function demoSlackStatus(): SlackStatus {
  return { configured: false, connected: false, channel: null, team: null };
}
