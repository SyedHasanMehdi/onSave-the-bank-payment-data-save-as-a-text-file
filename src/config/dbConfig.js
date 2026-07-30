import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseStringPromise } from 'xml2js';
import mssql from 'mssql';
import { logger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pools = new Map();

async function getDbConfig(companyCode) {
  const configPath = process.env.DB_CONFIG_PATH || path.join(__dirname, 'DBConfig.xml');
  const xml = fs.readFileSync(configPath, 'utf-8');
  const { DatabaseConfig } = await parseStringPromise(xml, { explicitArray: false });
  const db = [DatabaseConfig.Database].flat().find(d => d.$.Active === '1' && d.$.Type === 'SQLServer');

  if (!db) throw new Error('No active SQL Server found in DBConfig.xml');

  const code = companyCode || process.env.DEFAULT_COMPANY_CODE || '020';

  return {
    // DB_SERVER lets this module target the same SQL Server instance selected in SSMS.
    // Fall back to Focus's DBConfig.xml when no override is configured.
    server: process.env.DB_SERVER || db.Data_Source,
    database: `${db.Initial_Catalog}${code}`,
    user: db.User_Id,
    password: db.Password,
    options: { encrypt: false, trustServerCertificate: true },
  };
}

export async function getPool(companyCode) {
  const code = companyCode || process.env.DEFAULT_COMPANY_CODE || '020';
  const key = `Focus8${code}`;

  if (pools.get(key)?.connected) return pools.get(key);

  const config = await getDbConfig(code);
  logger.info(`[DB] Connecting → ${config.database}`);
  const pool = new mssql.ConnectionPool(config);
  await pool.connect();
  logger.info(`[DB] Connected → ${config.database}`);
  pools.set(key, pool);
  return pool;
}

export async function closePool(pool, companyCode) {
  if (!pool) return;

  const code = companyCode || process.env.DEFAULT_COMPANY_CODE || '020';
  const key = `Focus8${code}`;

  if (pool.connected) await pool.close();
  if (pools.get(key) === pool) pools.delete(key);
  logger.info(`[DB] Pool closed â†’ ${key}`);
}

export async function closeAllPools() {
  for (const [name, pool] of pools.entries()) {
    if (pool.connected) await pool.close();
    logger.info(`[DB] Pool closed → ${name}`);
  }
  pools.clear();
}
