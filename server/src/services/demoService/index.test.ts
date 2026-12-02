const owned = () => ({ collection: { deleteMany: jest.fn() } });
jest.mock('../../models/userModel', () => ({
  User: {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    countDocuments: jest.fn(),
    exists: jest.fn(),
    collection: { deleteMany: jest.fn(async () => ({ deletedCount: 1 })) },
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
  ['../../models/aiProviderKeyModel', 'AiProviderKey'],
])
  jest.doMock(path, () => ({ [name]: owned() }));
jest.mock('./seed', () => ({ seedDemoWorkspace: jest.fn() }));

import { Task } from '../../models/taskModel';
import { isDemoEmail } from '.';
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
const lean = (value: unknown) =>
  ({
    select: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(value),
  }) as never;

describe('demoService', () => {
  const saved = process.env.DEMO_ACCOUNTS;
  beforeEach(() => {
    jest.resetAllMocks();
    (
      User as unknown as { collection: { deleteMany: jest.Mock } }
    ).collection.deleteMany.mockResolvedValue({ deletedCount: 1 });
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
    jest.mocked(User.countDocuments).mockResolvedValueOnce(3).mockResolvedValueOnce(4);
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

  const taskDeletes = () =>
    (Task as unknown as { collection: { deleteMany: jest.Mock } }).collection;
  const userDeletes = () =>
    (User as unknown as { collection: { deleteMany: jest.Mock } }).collection.deleteMany;

  it('removes a half-made demo when seeding fails', async () => {
    jest
      .mocked(User.find)
      .mockReturnValueOnce(lean([]))
      .mockReturnValueOnce(lean([{ _id: 'demo2' }]));
    jest.mocked(User.countDocuments).mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'demo2' } as never);
    jest.mocked(seedDemoWorkspace).mockRejectedValueOnce(new Error('db'));
    await expect(createDemoAccount(now)).rejects.toThrow('db');
    expect(taskDeletes().deleteMany).toHaveBeenCalledWith({ owner: { $in: ['demo2'] } });
    expect(userDeletes()).toHaveBeenCalledWith({
      _id: { $in: ['demo2'] },
      demoExpiresAt: { $type: 'date' },
    });
  });

  it('backs out a demo that pushed the count over the cap in a race', async () => {
    jest
      .mocked(User.find)
      .mockReturnValueOnce(lean([]))
      .mockReturnValueOnce(lean([{ _id: 'late' }]));
    jest
      .mocked(User.countDocuments)
      .mockResolvedValueOnce(MAX_ACTIVE_DEMOS - 1)
      .mockResolvedValueOnce(MAX_ACTIVE_DEMOS + 1);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'late' } as never);
    await expect(createDemoAccount(now)).rejects.toMatchObject({ reason: 'full' });
    expect(seedDemoWorkspace).not.toHaveBeenCalled();
    expect(userDeletes()).toHaveBeenCalled();
  });

  it('still creates a demo when the background sweep fails', async () => {
    jest.mocked(User.find).mockImplementationOnce(() => {
      throw new Error('sweep down');
    });
    jest.mocked(User.countDocuments).mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    jest.mocked(User.create).mockResolvedValueOnce({ _id: 'ok', tokenVersion: 0 } as never);
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(createDemoAccount(now)).resolves.toMatchObject({ userId: 'ok' });
    error.mockRestore();
  });

  it('purges only confirmed demo accounts, through the driver, with everything they own', async () => {
    jest.mocked(User.find).mockReturnValueOnce(lean([]));
    await expect(deleteDemoAccount('real-user')).resolves.toBe(false);
    expect(User.find).toHaveBeenCalledWith({
      _id: { $in: ['real-user'] },
      demoExpiresAt: { $type: 'date' },
    });
    expect(taskDeletes().deleteMany).not.toHaveBeenCalled();

    jest.mocked(User.find).mockReturnValueOnce(lean([{ _id: 'demo3' }]));
    await expect(deleteDemoAccount('demo3')).resolves.toBe(true);
    expect(taskDeletes().deleteMany).toHaveBeenCalledWith({ owner: { $in: ['demo3'] } });
    expect(
      (OAuthTicket as unknown as { collection: { deleteMany: jest.Mock } }).collection.deleteMany,
    ).toHaveBeenCalledWith({ user: { $in: ['demo3'] } });
  });

  it('sweeps accounts that expired more than the grace period ago, in one batch', async () => {
    const query = lean([{ _id: 'old1' }, { _id: 'old2' }]);
    jest
      .mocked(User.find)
      .mockReturnValueOnce(query)
      .mockReturnValueOnce(lean([{ _id: 'old1' }, { _id: 'old2' }]));
    userDeletes().mockResolvedValueOnce({ deletedCount: 2 });
    await expect(sweepExpiredDemos(now)).resolves.toBe(2);
    expect(User.find).toHaveBeenCalledWith({
      demoExpiresAt: { $type: 'date', $lt: new Date(now.getTime() - DEMO_SWEEP_GRACE_MS) },
    });
    expect((query as unknown as { limit: jest.Mock }).limit).toHaveBeenCalledWith(25);
    expect(taskDeletes().deleteMany).toHaveBeenCalledTimes(1);
  });

  it('recognizes the reserved demo address space', () => {
    expect(isDemoEmail('demo-ab@DEMO.taskforge.invalid')).toBe(true);
    expect(isDemoEmail('pat@example.com')).toBe(false);
  });

  it('tells a demo account from a real one', async () => {
    jest.mocked(User.exists).mockResolvedValueOnce({ _id: 'd' } as never);
    await expect(isDemoAccount('d')).resolves.toBe(true);
    jest.mocked(User.exists).mockResolvedValueOnce(null);
    await expect(isDemoAccount('r')).resolves.toBe(false);
  });
});
