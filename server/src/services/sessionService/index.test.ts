jest.mock('../../models/userModel', () => ({ User: { findById: jest.fn() } }));

import jwt, { type JwtPayload } from 'jsonwebtoken';
import { User } from '../../models/userModel';

// jest.setup.ts replaces findSessionVersion for route tests; this file tests the real one.
const { findSessionVersion, readTokenVersion, signSessionToken } =
  jest.requireActual<typeof import('.')>('.');

const mockLookup = (result: unknown) => {
  const lean = jest.fn().mockResolvedValue(result);
  const select = jest.fn().mockReturnValue({ lean });
  jest.mocked(User.findById).mockReturnValue({ select } as never);
  return { select, lean };
};

const userId = '507f1f77bcf86cd799439011';

describe('sessionService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('signs a 7-day token carrying the account id and session version', () => {
    const payload = jwt.verify(signSessionToken(userId, 3), 'test-jwt-secret') as JwtPayload;
    expect(payload).toMatchObject({ id: userId, v: 3 });
    expect(payload.exp! - payload.iat!).toBe(7 * 24 * 60 * 60);
  });

  it('reads a missing or malformed version as 0', () => {
    expect(readTokenVersion({ v: 2 })).toBe(2);
    for (const v of [undefined, null, '2', -1, 1.5, Number.NaN, {}]) {
      expect(readTokenVersion({ v })).toBe(0);
    }
  });

  it('looks up only the stored version and treats a missing field or account as 0', async () => {
    const { select } = mockLookup({ tokenVersion: 4 });
    await expect(findSessionVersion(userId)).resolves.toBe(4);
    expect(User.findById).toHaveBeenCalledWith(userId);
    expect(select).toHaveBeenCalledWith('tokenVersion');
    mockLookup({});
    await expect(findSessionVersion(userId)).resolves.toBe(0);
    mockLookup(null);
    await expect(findSessionVersion(userId)).resolves.toBe(0);
  });

  it('does not query the database for an id that is not an ObjectId', async () => {
    await expect(findSessionVersion('owner')).resolves.toBe(0);
    await expect(findSessionVersion('twelve-chars')).resolves.toBe(0);
    expect(User.findById).not.toHaveBeenCalled();
  });

  it('passes a database failure to the caller', async () => {
    const lean = jest.fn().mockRejectedValue(new Error('down'));
    jest.mocked(User.findById).mockReturnValue({ select: () => ({ lean }) } as never);
    await expect(findSessionVersion(userId)).rejects.toThrow('down');
  });
});
