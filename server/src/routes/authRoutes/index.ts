import { Router } from 'express';
import {
  forgotPassword,
  login,
  logout,
  register,
  resetPassword,
} from '../../controllers/authController';
import {
  callback,
  completeLink,
  exchange,
  listIdentities,
  listProviders,
  removeIdentity,
  start,
  startLink,
} from '../../controllers/oauthController';
import { startDemo } from '../../controllers/demoController';
import { requireAuth } from '../../middleware/auth';
import { createAuthRateLimiters } from '../../middleware/authRateLimit';

const router = Router();
const limits = createAuthRateLimiters();

router.post('/register', ...limits.register, register);
router.post('/login', ...limits.login, login);
router.post('/logout', logout);
router.post('/forgot-password', ...limits.forgotPassword, forgotPassword);
router.post('/reset-password', ...limits.resetPassword, resetPassword);

// Google and GitHub sign-in on our own server (KAN-84); off until their client IDs are set.
router.get('/providers', listProviders);

// "Try the demo" (KAN-87): a private, short-lived sample workspace per visitor.
router.post('/demo', ...limits.demo, startDemo);
router.get('/oauth/:provider/start', ...limits.oauthStart, start);
router.get('/oauth/:provider/callback', ...limits.oauth, callback);
router.post('/oauth/exchange', ...limits.oauth, exchange);
router.post('/oauth/link/complete', ...limits.oauth, requireAuth, completeLink);
router.post('/oauth/:provider/link', ...limits.oauth, requireAuth, startLink);
router.get('/identities', requireAuth, listIdentities);
router.delete('/identities/:provider', ...limits.oauth, requireAuth, removeIdentity);

export default router;
