import { Router } from 'express';

const router = Router();

router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'genericcrm-api' });
});

router.get('/ready', (req, res) => {
  res.json({ status: 'ready' });
});

export default router;
