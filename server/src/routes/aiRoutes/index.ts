import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { getProviderStatus } from '../../ai/provider';
import {
  deleteSavedKey,
  getAiSettings,
  putAiChoice,
  putSavedKey,
  testConnection,
} from '../../controllers/aiSettingsController';
import { MemoryStore, rateLimit } from 'express-rate-limit';

const router = Router();
router.use(requireAuth);
// Capability metadata only. Execution waits for run permissions and approval tickets.
router.get('/status', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(getProviderStatus());
});

// Settings › AI provider (KAN-85).
// Tests call the provider with the user's key; bound them per user so a key cannot be hammered.
const testLimit = rateLimit({
  identifier: 'ai-test',
  windowMs: 10 * 60 * 1000,
  limit: 20,
  store: new MemoryStore(),
  keyGenerator: (req) => String(req.userId),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many connection tests. Try again in a few minutes.' },
});
router.get('/settings', getAiSettings);
router.put('/settings', putAiChoice);
router.put('/keys/:provider', putSavedKey);
router.delete('/keys/:provider', deleteSavedKey);
router.post('/test/:provider', testLimit, testConnection);
export default router;
