import { Router } from 'express';
import { getMessage } from '../controllers/message.controller.js';

const router = Router();

router.get('/message', getMessage);

export default router;
