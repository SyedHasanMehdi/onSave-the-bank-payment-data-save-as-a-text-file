export function validateQuery(req, res, next) {
  if (!req.body?.DocumentNumber) {
    return res.status(400).json({ result: -1, message: 'DocumentNumber is required.' });
  }

  next();
}
