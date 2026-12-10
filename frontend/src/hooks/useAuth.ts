import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '../api/endpoints';

export function useAuth() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['me'], queryFn: authApi.me, staleTime: 60_000, retry: false });

  const logout = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(['me'], null);
    },
  });

  return { user: query.data ?? null, loading: query.isLoading, logout };
}
