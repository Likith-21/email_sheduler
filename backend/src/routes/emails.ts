import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { getStats, listEmails, scheduleBatch } from '../services/emailService';
import { reindexAll } from '../services/search';
import { listSenders } from '../services/senders';
import { asyncHandler } from '../utils/errors';

const router = Router();
router.use(requireAuth);

const scheduleSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  body: z.string().trim().min(1, 'Body is required').max(100_000),
  recipients: z.array(z.string()).min(1, 'At least one recipient is required').max(100_000),
  startTime: z.coerce.date({ error: 'startTime must be a valid ISO date/time' }),
  /** delay between consecutive emails, in seconds */
  delaySeconds: z.coerce.number().min(0).max(86_400).default(0),
  hourlyLimit: z.coerce.number().int().min(1).max(100_000).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});

router.post(
  '/schedule',
  asyncHandler(async (req, res) => {
    const input = scheduleSchema.parse(req.body);
    const result = await scheduleBatch(req.user!.id, {
      subject: input.subject,
      body: input.body,
      recipients: input.recipients,
      startTime: input.startTime,
      delayMs: Math.round(input.delaySeconds * 1000),
      hourlyLimit: input.hourlyLimit,
      // header form is handy for Postman/curl; body field works too
      idempotencyKey: input.idempotencyKey ?? (req.header('Idempotency-Key') || undefined),
    });
    res.status(result.alreadyExisted ? 200 : 201).json(result);
  }),
);

const listSchema = z.object({
  tab: z.enum(['scheduled', 'sent']).default('scheduled'),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listSchema.parse(req.query);
    res.json(await listEmails(req.user!.id, query));
  }),
);

router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    res.json(await getStats(req.user!.id));
  }),
);

router.get(
  '/senders',
  asyncHandler(async (_req, res) => {
    const senders = await listSenders();
    res.json({
      senders: senders.map((s) => ({ id: s.id, email: s.email })),
      maxEmailsPerHourPerSender: env.maxEmailsPerHourPerSender,
      minDelayBetweenEmailsMs: env.minDelayBetweenEmailsMs,
    });
  }),
);

router.post(
  '/reindex',
  asyncHandler(async (_req, res) => {
    res.json({ indexed: await reindexAll() });
  }),
);

export default router;
