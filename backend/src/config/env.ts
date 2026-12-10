import 'dotenv/config';

function num(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Env var ${key} must be a number, got "${raw}"`);
  return n;
}

function str(key: string, fallback = ''): string {
  const raw = process.env[key];
  return raw === undefined || raw === '' ? fallback : raw;
}

function bool(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

const port = num('PORT', 4000);
const backendUrl = str('BACKEND_URL', `http://localhost:${port}`);

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  isProd: str('NODE_ENV', 'development') === 'production',
  port,
  backendUrl,
  frontendUrl: str('FRONTEND_URL', 'http://localhost:5173'),
  streamlitFrontend: bool('STREAMLIT_FRONTEND', false),
  jwtSecret: str('JWT_SECRET', 'dev-only-secret-change-me'),

  databaseUrl: str('DATABASE_URL', 'postgres://reachinbox:reachinbox@localhost:5432/reachinbox'),
  redisUrl: str('REDIS_URL', 'redis://localhost:6379'),
  elasticsearchUrl: str('ELASTICSEARCH_URL', 'http://localhost:9200'),
  elasticsearchEnabled: bool('ELASTICSEARCH_ENABLED', true),

  googleClientId: str('GOOGLE_CLIENT_ID'),
  googleClientSecret: str('GOOGLE_CLIENT_SECRET'),

  slackClientId: str('SLACK_CLIENT_ID'),
  slackClientSecret: str('SLACK_CLIENT_SECRET'),
  slackRedirectUri: str('SLACK_REDIRECT_URI', `${backendUrl}/api/slack/callback`),

  workerConcurrency: Math.max(1, num('WORKER_CONCURRENCY', 5)),
  minDelayBetweenEmailsMs: Math.max(0, num('MIN_DELAY_BETWEEN_EMAILS_MS', 2000)),
  maxEmailsPerHourPerSender: Math.max(1, num('MAX_EMAILS_PER_HOUR_PER_SENDER', 50)),
  senderCount: Math.max(1, num('SENDER_COUNT', 3)),
  etherealUser: str('ETHEREAL_USER'),
  etherealPass: str('ETHEREAL_PASS'),
  jobAttempts: Math.max(1, num('JOB_ATTEMPTS', 3)),
  jobBackoffMs: Math.max(0, num('JOB_BACKOFF_MS', 5000)),
  processingLockSeconds: Math.max(10, num('PROCESSING_LOCK_SECONDS', 120)),
  runWorkerInApi: bool('RUN_WORKER_IN_API', true),

  bullBoardUser: str('BULL_BOARD_USER', 'admin'),
  bullBoardPassword: str('BULL_BOARD_PASSWORD', 'admin'),
};

export type Env = typeof env;
