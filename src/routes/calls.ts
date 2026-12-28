import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { iceServers } from '../services/callService';

const router = Router();

router.get('/ice-servers', authenticate, (req, res: Response) => {
  res.json({ iceServers: iceServers((req as AuthRequest).user!.userId) });
});

export default router;
