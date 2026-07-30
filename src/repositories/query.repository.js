import { closePool, getPool } from '../config/dbConfig.js';
import { logger } from '../config/logger.js';
import { getPaymentAdviceQuery } from '../queries/paymentAdvice.query.js';

export async function executePaymentAdviceQuery(documentNumber, companyCode) {
  let pool;

  try {
    pool = await getPool(companyCode);
    const result = await pool.request().query(getPaymentAdviceQuery(documentNumber));
    logger.info(`[Repository] Rows returned: ${result.recordset?.length ?? 0}`);
    return result.recordset || [];
  } finally {
    await closePool(pool, companyCode);
  }
}
