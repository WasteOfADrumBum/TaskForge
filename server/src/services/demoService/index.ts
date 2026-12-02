import { randomBytes } from 'node:crypto';
import type { Model } from 'mongoose';
import { Agent } from '../../models/agentModel';
import { AiProviderKey } from '../../models/aiProviderKeyModel';
import { AuditEvent } from '../../models/auditEventModel';
import { Brand } from '../../models/brandModel';
import { Goal } from '../../models/goalModel';
import { SavedJob } from '../../models/jobModel';
import { KnowledgeDenial } from '../../models/knowledgeDenialModel';
import { KnowledgeSource } from '../../models/knowledgeSourceModel';
import { LearningItem } from '../../models/learningModel';
import { OAuthTicket } from '../../models/oauthTicketModel';
import { PasswordReset } from '../../models/passwordResetModel';
import { Project } from '../../models/projectModel';
import { Resume } from '../../models/resumeModel';
import { Review } from '../../models/reviewModel';
import { Run } from '../../models/runModel';
import { Skill } from '../../models/skillModel';
import { Task } from '../../models/taskModel';
import { User } from '../../models/userModel';
import { seedDemoWorkspace } from './seed';

// "Try the demo" (KAN-87): each visitor gets their own short-lived account with sample data, so
// nobody sees anyone else's work and no real data is ever shown. Nothing here calls an AI model.
export const DEMO_TTL_MS = 2 * 60 * 60 * 1000;
// Expired accounts are removed a little after their session token stops working.
export const DEMO_SWEEP_GRACE_MS = 10 * 60 * 1000;
export const MAX_ACTIVE_DEMOS = 100;
export const DEMO_EMAIL_DOMAIN = '@demo.taskforge.invalid';
export const isDemoEmail = (email: string) => email.toLowerCase().endsWith(DEMO_EMAIL_DOMAIN);
const SWEEP_BATCH = 25;

export class DemoUnavailableError extends Error {
  constructor(public readonly reason: 'off' | 'full') {
    super(reason);
    this.name = 'DemoUnavailableError';
  }
}

export const demoAccountsEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  env.DEMO_ACCOUNTS?.trim().toLowerCase() !== 'off';

// Every collection that holds a user's data, by the field that names the user.
const OWNED: Array<[Model<never>, 'owner' | 'user']> = [
  [Task, 'owner'],
  [Project, 'owner'],
  [Agent, 'owner'],
  [Run, 'owner'],
  [Goal, 'owner'],
  [Review, 'owner'],
  [LearningItem, 'owner'],
  [Skill, 'owner'],
  [SavedJob, 'owner'],
  [Resume, 'owner'],
  [Brand, 'owner'],
  [KnowledgeSource, 'owner'],
  [KnowledgeDenial, 'owner'],
  [AuditEvent, 'owner'],
  [PasswordReset, 'user'],
  [OAuthTicket, 'user'],
  [AiProviderKey, 'owner'],
] as unknown as Array<[Model<never>, 'owner' | 'user']>;

// For the coverage test: every model that stores a user's data must be listed above.
export const demoOwnedModels = () => OWNED.map(([model, field]) => [model.modelName, field]);

const DEMO_ONLY = { $type: 'date' } as const;

// Purge demo accounts and everything they own. This goes through the driver, not Mongoose:
// runs, audit events and knowledge records are append-only, and their models refuse deletes on
// purpose. A demo's records are throwaway sample work, so this demo-only path is the one place
// they are removed. The user filter guarantees no real account is ever touched.
const purgeDemoAccounts = async (ids: unknown[]) => {
  if (!ids.length) return 0;
  const demos = await User.find({ _id: { $in: ids }, demoExpiresAt: DEMO_ONLY })
    .select('_id')
    .lean<Array<{ _id: unknown }>>();
  const confirmed = demos.map((demo) => demo._id);
  if (!confirmed.length) return 0;
  for (const [model, field] of OWNED)
    await model.collection.deleteMany({ [field]: { $in: confirmed } });
  const result = await User.collection.deleteMany({
    _id: { $in: confirmed },
    demoExpiresAt: DEMO_ONLY,
  } as never);
  return result.deletedCount ?? 0;
};

export const deleteDemoAccount = async (userId: unknown) => (await purgeDemoAccounts([userId])) > 0;

export const sweepExpiredDemos = async (now = new Date()) => {
  const expired = await User.find({
    demoExpiresAt: { $type: 'date', $lt: new Date(now.getTime() - DEMO_SWEEP_GRACE_MS) },
  })
    .select('_id')
    .limit(SWEEP_BATCH)
    .lean<Array<{ _id: unknown }>>();
  return purgeDemoAccounts(expired.map((user) => user._id));
};

// Never let cleanup hold up or break a visitor's new demo.
const sweepInBackground = (now: Date) => {
  sweepExpiredDemos(now).catch(() => console.error('Demo sweep failed'));
};

export const createDemoAccount = async (now = new Date()) => {
  if (!demoAccountsEnabled()) throw new DemoUnavailableError('off');
  sweepInBackground(now);
  const active = await User.countDocuments({ demoExpiresAt: { $gt: now } });
  if (active >= MAX_ACTIVE_DEMOS) throw new DemoUnavailableError('full');
  const expiresAt = new Date(now.getTime() + DEMO_TTL_MS);
  const user = await User.create({
    // A reserved .invalid address: it can never receive mail or match a real person.
    email: `demo-${randomBytes(12).toString('hex')}${DEMO_EMAIL_DOMAIN}`,
    demoExpiresAt: expiresAt,
  });
  // Parallel requests can all pass the count above; re-count and back out if this one went over.
  const after = await User.countDocuments({ demoExpiresAt: { $gt: now } });
  if (after > MAX_ACTIVE_DEMOS) {
    await deleteDemoAccount(user._id).catch(() => undefined);
    throw new DemoUnavailableError('full');
  }
  try {
    await seedDemoWorkspace(user._id, now);
  } catch (error) {
    await deleteDemoAccount(user._id).catch(() => undefined);
    throw error;
  }
  return { userId: String(user._id), tokenVersion: user.tokenVersion ?? 0, expiresAt };
};

export const isDemoAccount = async (userId: string) =>
  Boolean(await User.exists({ _id: userId, demoExpiresAt: DEMO_ONLY }));

// Removes expired demo accounts every 15 minutes even when nobody starts a new demo.
export const startDemoSweeper = (intervalMs = 15 * 60 * 1000) => {
  const timer = setInterval(() => {
    sweepExpiredDemos().catch(() => console.error('Demo sweep failed'));
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
};
