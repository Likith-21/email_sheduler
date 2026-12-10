export type EmailStatus = 'scheduled' | 'processing' | 'sent' | 'failed';

export interface EmailRow {
  id: string;
  user_id: string;
  batch_id: string | null;
  sender_id: string;
  to_email: string;
  subject: string;
  body: string;
  scheduled_at: Date;
  hourly_limit: number;
  status: EmailStatus;
  reserved_window: string | null; // BIGINT comes back as string from pg
  attempts: number;
  claimed_at: Date | null;
  sent_at: Date | null;
  message_id: string | null;
  preview_url: string | null;
  error: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface SenderRow {
  id: string;
  email: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
}

export interface UserRow {
  id: string;
  google_id: string;
  email: string;
  name: string;
  avatar_url: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface EmailJobData {
  emailId: string;
}
