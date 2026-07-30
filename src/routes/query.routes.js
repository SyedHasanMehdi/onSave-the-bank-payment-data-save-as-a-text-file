import { Router } from 'express';
import { runQuery } from '../controllers/query.controller.js';
import { validateQuery } from '../middleware/queryValidation.middleware.js';

const router = Router();

router.post('/', validateQuery, runQuery);

export default router;
