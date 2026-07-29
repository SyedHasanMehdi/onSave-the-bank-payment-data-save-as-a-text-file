import { Router } from 'express';
import { runQuery } from '../controllers/query.controller.js';

const router = Router();

router.post('/', runQuery);

export default router;
