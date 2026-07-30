import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { getPool, closeAllPools, closePool } from './config/dbConfig.js';
import { logger } from './config/logger.js';
import queryRoutes from './routes/query.routes.js';
import { logRequestResponse } from './middleware/requestResponseLogger.middleware.js';

const app = express();
const PORT = Number(process.env.PORT || 8000);

app.use(cors());
app.use(express.json());
app.use(logRequestResponse);

app.use('/api/query', queryRoutes);

app.listen(PORT, async () => {
  logger.info(`[Server] Running on port ${PORT}`);

  // Test DB connection at startup
  let pool;
  try {
    pool = await getPool();
    await pool.request().query('SELECT 1 AS connected');
    logger.info(`[Server] Database connected successfully ✔`);
  } catch (err) {
    logger.error(`[Server] Database connection failed ✘ → ${err.message}`);
  } finally {
    await closePool(pool);
  }
});

process.on('SIGINT', async () => {
  await closeAllPools();
  process.exit(0);
});
