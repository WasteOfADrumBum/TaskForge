import { randomBytes } from 'node:crypto';
import type { Model } from 'mongoose';
import { Agent } from '../../models/agentModel';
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
] as unknown as Array<[Model<never>, 'owner' | 'user']>;

export const deleteDemoAccount = async (userId: unknown) => {
  // Only ever a demo account: a real account can never reach this path.
  const user = await User.findOne({ _id: userId, demoExpiresAt: { $exists: true } }).select('_id');
  if (!user) return false;
  for (const [model, field] of OWNED) await model.deleteMany({ [field]: user._id } as never);
  await User.deleteOne({ _id: user._id, demoExpiresAt: { $exists: true } });
  return true;
};

export const sweepExpiredDemos = async (now = new Date()) => {
  const expired = await User.find({
    demoExpiresAt: { $lt: new Date(now.getTime() - DEMO_SWEEP_GRACE_MS) },
  })
    .select('_id')
    .limit(SWEEP_BATCH)
    .lean<Array<{ _id: unknown }>>();
  let removed = 0;
  for (const { _id } of expired) if (await deleteDemoAccount(_id)) removed += 1;
  return removed;
};

export const createDemoAccount = async (now = new Date()) => {
  if (!demoAccountsEnabled()) throw new DemoUnavailableError('off');
  await sweepExpiredDemos(now);
  const active = await User.countDocuments({ demoExpiresAt: { $gt: now } });
  if (active >= MAX_ACTIVE_DEMOS) throw new DemoUnavailableError('full');
  const expiresAt = new Date(now.getTime() + DEMO_TTL_MS);
  const user = await User.create({
    // A reserved .invalid address: it can never receive mail or match a real person.
    email: `demo-${randomBytes(12).toString('hex')}@demo.taskforge.invalid`,
    demoExpiresAt: expiresAt,
  });
  try {
    await seedDemoWorkspace(user._id, now);
  } catch (error) {
    await deleteDemoAccount(user._id).catch(() => undefined);
    throw error;
  }
  return { userId: String(user._id), tokenVersion: user.tokenVersion ?? 0, expiresAt };
};

export const isDemoAccount = async (userId: string) =>
  Boolean(await User.exists({ _id: userId, demoExpiresAt: { $exists: true } }));

// Removes expired demo accounts every 15 minutes even when nobody starts a new demo.
export const startDemoSweeper = (intervalMs = 15 * 60 * 1000) => {
  const timer = setInterval(() => {
    sweepExpiredDemos().catch(() => console.error('Demo sweep failed'));
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
};
