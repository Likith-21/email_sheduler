import { Pool } from 'pg';
import { env } from '../config/env';

export const pool = new Pool({ connectionString: env.databaseUrl, max: 20 });

pool.on('error', (err) => {
  console.error('[db] unexpected idle client error', err);
});
