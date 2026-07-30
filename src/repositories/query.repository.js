import { closePool, getPool } from '../config/dbConfig.js';
import { logger } from '../config/logger.js';

export async function executeQuery(query, companyCode) {
  let pool;

  try {
    pool = await getPool(companyCode);
    const result = await pool.request().query(query);
    logger.info(`[Repository] Rows returned: ${result.recordset?.length ?? 0}`);
    return result.recordset || [];
  } finally {
    await closePool(pool, companyCode);
  }
}
