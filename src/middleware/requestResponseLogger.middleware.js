import { fileLogger } from '../config/logger.js';

function stringify(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return '[Unable to serialize value]';
  }
}

export function logRequestResponse(req, res, next) {
  const startedAt = Date.now();
  let responseBody;
  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);

  res.json = (body) => {
    responseBody = body;
    return originalJson(body);
  };

  res.send = (body) => {
    if (responseBody === undefined) responseBody = body;
    return originalSend(body);
  };

  res.on('finish', () => {
    fileLogger.info(
      `[HTTP] ${req.method} ${req.originalUrl} | request=${stringify({
        params: req.params,
        query: req.query,
        body: req.body,
      })} | response=${stringify({
        statusCode: res.statusCode,
        body: responseBody,
      })} | durationMs=${Date.now() - startedAt}`
    );
  });

  next();
}
