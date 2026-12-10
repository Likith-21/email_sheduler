import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { emailsApi } from '../api/endpoints';
import type { Tab } from '../types';

const REFRESH_MS = 5000;

export function useEmailList(params: { tab: Tab; q: string; page: number; limit: number }) {
  return useQuery({
    queryKey: ['emails', params],
    queryFn: () => emailsApi.list(params),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS, // live-ish view while emails move scheduled -> sent
  });
}

export const useEmailStats = () =>
  useQuery({ queryKey: ['stats'], queryFn: emailsApi.stats, refetchInterval: REFRESH_MS });

export const useSendersInfo = () =>
  useQuery({ queryKey: ['senders'], queryFn: emailsApi.senders, staleTime: 5 * 60_000 });
