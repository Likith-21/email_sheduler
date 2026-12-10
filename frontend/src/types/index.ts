export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export type EmailStatus = 'scheduled' | 'processing' | 'sent' | 'failed';
export type Tab = 'scheduled' | 'sent';

export interface EmailItem {
  id: string;
  toEmail: string;
  subject: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  senderEmail: string;
  previewUrl: string | null;
  error: string | null;
  attempts: number;
}

export interface EmailListResponse {
  items: EmailItem[];
  total: number;
  page: number;
  limit: number;
  searchEngine: 'elasticsearch' | 'postgres' | 'none';
}

export interface EmailStats {
  scheduled: number;
  processing: number;
  sent: number;
  failed: number;
}

export interface ScheduleRequest {
  subject: string;
  body: string;
  recipients: string[];
  startTime: string; // ISO
  delaySeconds: number;
  hourlyLimit: number;
  idempotencyKey?: string;
}

export interface ScheduleResponse {
  batchId: string;
  scheduled: number;
  skippedInvalid: number;
  skippedDuplicates: number;
  alreadyExisted: boolean;
}

export interface SendersInfo {
  senders: { id: string; email: string }[];
  maxEmailsPerHourPerSender: number;
  minDelayBetweenEmailsMs: number;
}

export interface SlackStatus {
  configured: boolean;
  connected: boolean;
  channel: string | null;
  team: string | null;
}
