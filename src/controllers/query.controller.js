import { executeQuery } from '../repositories/query.repository.js';
import { logger } from '../config/logger.js';

export async function runQuery(req, res) {
  const { Query, CompanyCode } = req.body;

  if (!Query) {
    return res.status(400).json({ result: -1, message: 'Query is required.' });
  }

  logger.info(`[Controller] CompanyCode: ${CompanyCode || 'default'}`);

  try {
    const rows = await executeQuery(Query, CompanyCode);
    return res.json({ result: 1, data: [{ Table: rows }] });
  } catch (err) {
    logger.error(`[Controller] Error: ${err.message}`);
    return res.status(500).json({ result: -1, message: err.message, data: [] });
  }
}
