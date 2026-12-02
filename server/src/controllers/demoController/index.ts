import type { Request, Response } from 'express';
import { DemoUnavailableError, createDemoAccount } from '../../services/demoService';
import { signSessionToken } from '../../services/sessionService';

// POST /api/auth/demo (KAN-87): a fresh, private demo workspace for this visitor.
export const startDemo = async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { userId, tokenVersion, expiresAt } = await createDemoAccount();
    const expiresInSeconds = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
    return res.status(201).json({
      message: 'Demo workspace ready',
      token: signSessionToken(userId, tokenVersion, { expiresInSeconds }),
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof DemoUnavailableError) {
      if (error.reason === 'full') res.set('Retry-After', '300');
      return res.status(503).json({
        message:
          error.reason === 'off'
            ? 'The demo is turned off right now. Create a free account instead.'
            : 'The demo is busy right now. Try again in a few minutes, or create a free account.',
      });
    }
    console.error('Demo workspace could not be created');
    return res.status(500).json({ message: 'Server error' });
  }
};
