import express from 'express';
import pg from 'pg';
import pino from 'pino';
import pinoHttp from 'pino-http';
import fs from 'fs';
import { randomUUID } from 'crypto';

fs.mkdirSync('/app/logs', { recursive: true });

const logger = pino({
  transport: {
    targets: [
      { target: 'pino/file', options: { destination: '/app/logs/app.log' } }
    ]
  }
});

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

// Postgres 启动比 Node 慢，重试等待
async function waitForDb() {
  for (let i = 0; i < 10; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      logger.warn({ attempt: i + 1, err: e.message }, 'waiting for postgres...');
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  throw new Error('Postgres not ready after 10 attempts');
}

await waitForDb();

await pool.query(`
  CREATE TABLE IF NOT EXISTS messages (
    id SERIAL PRIMARY KEY,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  )
`);

const app = express();
app.use(express.json());
app.use(pinoHttp({ logger, genReqId: () => randomUUID() }));

app.get('/api/messages', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM messages ORDER BY id DESC LIMIT 50');
    res.json(rows);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/messages', async (req, res) => {
  const { content } = req.body;
  if (!content) return res.status(400).json({ error: 'content is required' });
  try {
    const { rows } = await pool.query(
      'INSERT INTO messages (content) VALUES ($1) RETURNING *',
      [content]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.listen(3000, '0.0.0.0', () => {
  logger.info('Backend listening on port 3000');
});
