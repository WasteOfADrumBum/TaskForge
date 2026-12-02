const owned = () => ({ deleteMany: jest.fn(), insertMany: jest.fn() });
jest.mock('../../models/userModel', () => ({
  User: {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    countDocuments: jest.fn(),
    deleteOne: jest.fn(),
    exists: jest.fn(),
  },
}));
for (const [path, name] of [
  ['../../models/taskModel', 'Task'],
  ['../../models/projectModel', 'Project'],
  ['../../models/agentModel', 'Agent'],
  ['../../models/runModel', 'Run'],
  ['../../models/goalModel', 'Goal'],
  ['../../models/reviewModel', 'Review'],
  ['../../models/learningModel', 'LearningItem'],
  ['../../models/skillModel', 'Skill'],
  ['../../models/jobModel', 'SavedJob'],
  ['../../models/resumeModel', 'Resume'],
  ['../../models/brandModel', 'Brand'],
  ['../../models/knowledgeSourceModel', 'KnowledgeSource'],
  ['../../models/knowledgeDenialModel', 'KnowledgeDenial'],
  ['../../models/auditEventModel', 'AuditEvent'],
  ['../../models/passwordResetModel', 'PasswordReset'],
  ['../../models/oauthTicketModel', 'OAuthTicket'],
])
  jest.doMock(path, () => ({ [name]: owned() }));
jest.mock('./seed', () => ({ seedDemoWorkspace: jest.fn() }));

import { Task } from '../../models/taskModel';
import { OAuthTicket } from '../../models/oauthTicketModel';
import { User } from '../../models/userModel';
import { seedDemoWorkspace } from './seed';
import {
  DEMO_SWEEP_GRACE_MS,
  DEMO_TTL_MS,
  DemoUnavailableError,
  MAX_ACTIVE_DEMOS,
  createDemoAccount,
  deleteDemoAccount,
  demoAccountsEnabled,
  isDemoAccount,
  sweepExpiredDemos,
} from '.';

const now = new Date('2026-12-02T15:00:00Z');
const select = (value: unknown) => ({ select: jest.fn().mockResolvedValue(value) }) as never;
const lean = (value: unknown) =>
  ({
    select: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
  }) as never;

describe('demoService', () => {
  const saved = process.env.DEMO_ACCOUNTS;
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.DEMO_ACCOUNTS;
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.DEMO_ACCOUNTS;
    else process.env.DEMO_ACCOUNTS = saved;
  });

  it('is on unless the owner sets DEMO_ACCOUNTS=off', () => {
    expect(demoAccountsEnabled({})).toBe(true);
    expect(demoAccountsEnabled({ DEMO_ACCOUNTS: ' OFF ' })).toBe(false);
  });

  it('creates a password-less account on a reserved address that expires in two hours, with sample data', async () => {
    jest.mocked(User.find).mockReturnValueOnce(lean([]));
    jest.mocked(User.countDocuments).mockResolvedValueOnce(3);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'demo1', tokenVersion: 0 } as never);
    const result = await createDemoAccount(now);
    const created = jest.mocked(User.create).mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(created.email).toMatch(/^demo-[0-9a-f]{24}@demo\.taskforge\.invalid$/);
    expect(created).not.toHaveProperty('password');
    expect(created.demoExpiresAt).toEqual(new Date(now.getTime() + DEMO_TTL_MS));
    expect(seedDemoWorkspace).toHaveBeenCalledWith('demo1', now);
    expect(result).toEqual({
      userId: 'demo1',
      tokenVersion: 0,
      expiresAt: new Date(now.getTime() + DEMO_TTL_MS),
    });
  });

  it('refuses when turned off or when the active cap is reached', async () => {
    process.env.DEMO_ACCOUNTS = 'off';
    await expect(createDemoAccount(now)).rejects.toMatchObject({ reason: 'off' });
    delete process.env.DEMO_ACCOUNTS;
    jest.mocked(User.find).mockReturnValueOnce(lean([]));
    jest.mocked(User.countDocuments).mockResolvedValueOnce(MAX_ACTIVE_DEMOS);
    await expect(createDemoAccount(now)).rejects.toBeInstanceOf(DemoUnavailableError);
    expect(User.create).not.toHaveBeenCalled();
  });

  it('removes a half-made demo when seeding fails', async () => {
    jest.mocked(User.find).mockReturnValueOnce(lean([]));
    jest.mocked(User.countDocuments).mockResolvedValueOnce(0);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'demo2' } as never);
    jest.mocked(seedDemoWorkspace).mockRejectedValueOnce(new Error('db'));
    jest.mocked(User.findOne).mockReturnValueOnce(select({ _id: 'demo2' }));
    await expect(createDemoAccount(now)).rejects.toThrow('db');
    expect(Task.deleteMany).toHaveBeenCalledWith({ owner: 'demo2' });
    expect(User.deleteOne).toHaveBeenCalledWith({
      _id: 'demo2',
      demoExpiresAt: { $exists: true },
    });
  });

  it('deletes only demo accounts, with everything they own', async () => {
    jest.mocked(User.findOne).mockReturnValueOnce(select(null));
    await expect(deleteDemoAccount('real-user')).resolves.toBe(false);
    expect(User.findOne).toHaveBeenCalledWith({
      _id: 'real-user',
      demoExpiresAt: { $exists: true },
    });
    expect(Task.deleteMany).not.toHaveBeenCalled();

    jest.mocked(User.findOne).mockReturnValueOnce(select({ _id: 'demo3' }));
    await expect(deleteDemoAccount('demo3')).resolves.toBe(true);
    expect(Task.deleteMany).toHaveBeenCalledWith({ owner: 'demo3' });
    expect(OAuthTicket.deleteMany).toHaveBeenCalledWith({ user: 'demo3' });
  });

  it('sweeps accounts that expired more than the grace period ago, in batches', async () => {
    const query = lean([{ _id: 'old1' }, { _id: 'old2' }]);
    jest.mocked(User.find).mockReturnValueOnce(query);
    jest
      .mocked(User.findOne)
      .mockReturnValueOnce(select({ _id: 'old1' }))
      .mockReturnValueOnce(select(null));
    await expect(sweepExpiredDemos(now)).resolves.toBe(1);
    expect(User.find).toHaveBeenCalledWith({
      demoExpiresAt: { $lt: new Date(now.getTime() - DEMO_SWEEP_GRACE_MS) },
    });
    expect((query as unknown as { limit: jest.Mock }).limit).toHaveBeenCalledWith(25);
  });

  it('tells a demo account from a real one', async () => {
    jest.mocked(User.exists).mockResolvedValueOnce({ _id: 'd' } as never);
    await expect(isDemoAccount('d')).resolves.toBe(true);
    jest.mocked(User.exists).mockResolvedValueOnce(null);
    await expect(isDemoAccount('r')).resolves.toBe(false);
  });
});
