import { Router } from 'express';
import { createHealthController } from '../controllers/health-controller.js';

export function createHealthRouter({ getDatabaseStatus, environment }) {
  const router = Router();
  router.get('/', createHealthController({ getDatabaseStatus, environment }));
  return router;
}
