import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorMessage } from '../api/client';
import { slackApi } from '../api/endpoints';
import { Button } from './ui/Button';
import { useToast } from './ui/Toast';

export function SlackConnect() {
  const toast = useToast();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['slack'], queryFn: slackApi.status });

  const test = useMutation({
    mutationFn: slackApi.test,
    onSuccess: () => toast.success('Test message sent to Slack'),
    onError: (e) => toast.error(getErrorMessage(e)),
  });
  const disconnect = useMutation({
    mutationFn: slackApi.disconnect,
    onSuccess: () => {
      toast.info('Slack disconnected');
      void qc.invalidateQueries({ queryKey: ['slack'] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (status.isLoading || !status.data) return null;
  const s = status.data;

  if (!s.connected) {
    return (
      <Button
        variant="secondary"
        onClick={() => {
          window.location.href = slackApi.connectUrl;
        }}
        title={s.configured ? 'Get a Slack alert when a sender hits its hourly limit' : 'Slack OAuth keys are not configured on the server'}
        disabled={!s.configured}
      >
        <SlackMark /> Connect Slack
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-surface py-1 pl-3 pr-1">
      <SlackMark />
      <span className="text-sm font-semibold">{s.channel ?? s.team ?? 'Slack'} connected</span>
      <Button variant="ghost" size="sm" onClick={() => test.mutate()} loading={test.isPending}>
        Test
      </Button>
      <Button variant="ghost" size="sm" onClick={() => disconnect.mutate()} loading={disconnect.isPending}>
        Disconnect
      </Button>
    </div>
  );
}

function SlackMark() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
      <path fill="#36C5F0" d="M5.04 15.16a2.52 2.52 0 1 1-2.52-2.52h2.52zm1.27 0a2.52 2.52 0 0 1 5.04 0v6.3a2.52 2.52 0 0 1-5.04 0z" />
      <path fill="#2EB67D" d="M8.83 5.04a2.52 2.52 0 1 1 2.52-2.52v2.52zm0 1.27a2.52 2.52 0 0 1 0 5.04H2.52a2.52 2.52 0 0 1 0-5.04z" />
      <path fill="#ECB22E" d="M18.96 8.83a2.52 2.52 0 1 1 2.52 2.52h-2.52zm-1.27 0a2.52 2.52 0 0 1-5.04 0V2.52a2.52 2.52 0 0 1 5.04 0z" />
      <path fill="#E01E5A" d="M15.17 18.96a2.52 2.52 0 1 1-2.52 2.52v-2.52zm0-1.27a2.52 2.52 0 0 1 0-5.04h6.31a2.52 2.52 0 0 1 0 5.04z" />
    </svg>
  );
}
