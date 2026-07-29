import fs from 'fs';
import path from 'path';
import { Writable } from 'stream';
import { createLogger, format, transports } from 'winston';
import dayjs from 'dayjs';

const LOG_DIR = 'C:\\Windows\\Temp';

const logStream = new Writable({
  write(chunk, encoding, callback) {
    const file = path.join(LOG_DIR, `payment-advice-service-${dayjs().format('YYYY-MM-DD')}.log`);
    fs.appendFile(file, chunk, encoding, callback);
  },
});

export const logger = createLogger({
  level: 'info',
  format: format.combine(
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    format.printf(({ timestamp, level, message }) => `${timestamp} [${level.toUpperCase()}] ${message}`)
  ),
  transports: [
    new transports.Console(),
    new transports.Stream({ stream: logStream }),
  ],
});
