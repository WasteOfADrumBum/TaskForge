import { Router } from 'express';
import { MemoryStore, rateLimit } from 'express-rate-limit';
import { requireAuth } from '../../middleware/auth';
import {
  createRunHandler,
  handoffRunHandler,
  handoffHistoryHandler,
  cancelRunHandler,
  runAuditHandler,
  denialAuditHandler,
  executeRunGuard,
  getRunHandler,
  listRunsHandler,
  pendingReviewsHandler,
  reviewRunHandler,
  browserPromptHandler,
  browserResultHandler,
} from '../../controllers/runController';
const router = Router();
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(requireAuth);
router.get('/', listRunsHandler);
router.post('/', createRunHandler);
router.get('/audit/denials', denialAuditHandler);
router.get('/approvals', pendingReviewsHandler);
router.get('/:id', getRunHandler);
router.get('/:id/handoffs', handoffHistoryHandler);
router.post('/:id/handoff', handoffRunHandler);
router.get('/:id/audit', runAuditHandler);
router.post('/:id/execute', executeRunGuard);
// A browser run polls about once a second while its local model works; bound it per user.
const browserRelayLimit = rateLimit({
  identifier: 'browser-relay',
  windowMs: 5 * 60 * 1000,
  limit: 400,
  store: new MemoryStore(),
  keyGenerator: (req) => String(req.userId),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many local model requests. Try again in a few minutes.' },
});
router.get('/:id/browser-prompt', browserRelayLimit, browserPromptHandler);
router.post('/:id/browser-result', browserRelayLimit, browserResultHandler);
router.post('/:id/cancel', cancelRunHandler);
router.post('/:id/review', reviewRunHandler);
export default router;
