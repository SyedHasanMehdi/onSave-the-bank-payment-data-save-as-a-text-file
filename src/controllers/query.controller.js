import { executePaymentAdviceQuery } from '../repositories/query.repository.js';
import { logger } from '../config/logger.js';

export async function runQuery(req, res) {
  const { DocumentNumber, CompanyCode } = req.body;
  try {
    const rows = await executePaymentAdviceQuery(DocumentNumber, CompanyCode);
    return res.json({ result: 1, data: [{ Table: rows }] });
  } catch (err) {
    logger.error(`[Controller] Error: ${err.message}`);
    return res.status(500).json({ result: -1, message: err.message, data: [] });
  }
}
