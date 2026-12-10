import type {
  EmailListResponse,
  EmailStats,
  ScheduleRequest,
  ScheduleResponse,
  SendersInfo,
  SlackStatus,
  Tab,
  User,
} from '../types';
import { ApiRequestError, request } from './client';
import {
  demoList,
  demoLogin,
  demoLogout,
  demoMe,
  demoSchedule,
  demoSenders,
  demoSlackStatus,
  demoStats,
  isDemoHost,
} from './demo';

const demoMode = isDemoHost();

export const authApi = {
  /** Resolves to null (instead of throwing) when the visitor is simply logged out. */
  me: async (): Promise<User | null> => {
    if (demoMode) return demoMe();
    try {
      return (await request<{ user: User }>('/api/auth/me')).user;
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return null;
      throw err;
    }
  },
  logout: () => {
    if (demoMode) {
      demoLogout();
      return Promise.resolve({ ok: true as const });
    }
    return request<{ ok: true }>('/api/auth/logout', { method: 'POST' });
  },
  devLogin: async (): Promise<void> => {
    if (!demoMode) {
      await request<{ ok: true }>('/api/auth/dev-login', { method: 'POST' });
      return;
    }
    demoLogin();
  },
};

export const emailsApi = {
  list: (params: { tab: Tab; q: string; page: number; limit: number }) => {
    if (demoMode) return Promise.resolve(demoList(params));
    const qs = new URLSearchParams({
      tab: params.tab,
      page: String(params.page),
      limit: String(params.limit),
    });
    if (params.q.trim()) qs.set('q', params.q.trim());
    return request<EmailListResponse>(`/api/emails?${qs}`);
  },
  stats: () => demoMode ? Promise.resolve(demoStats()) : request<EmailStats>('/api/emails/stats'),
  senders: () => demoMode ? Promise.resolve(demoSenders()) : request<SendersInfo>('/api/emails/senders'),
  schedule: (body: ScheduleRequest) => demoMode
    ? Promise.resolve(demoSchedule(body))
    : request<ScheduleResponse>('/api/emails/schedule', { method: 'POST', body: JSON.stringify(body) }),
};

export const slackApi = {
  status: () => demoMode ? Promise.resolve(demoSlackStatus()) : request<SlackStatus>('/api/slack/status'),
  test: () => request<{ ok: true }>('/api/slack/test', { method: 'POST' }),
  disconnect: () => request<{ ok: true }>('/api/slack', { method: 'DELETE' }),
  /** Full-page navigation: starts Slack's OAuth authorize flow. */
  connectUrl: '/api/slack/connect',
};
