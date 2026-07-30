export function validateQuery(req, res, next) {
  if (!req.body?.Query) {
    return res.status(400).json({ result: -1, message: 'Query is required.' });
  }

  next();
}
