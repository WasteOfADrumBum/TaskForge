process.env.JWT_SECRET = 'test-jwt-secret';

// Route unit tests sign tokens without a database. Every account counts as session version 0
// unless a test mocks this module itself (KAN-82). A plain function, so resetAllMocks keeps it.
jest.mock('./src/services/sessionService', () => ({
  ...jest.requireActual('./src/services/sessionService'),
  findSessionVersion: async () => 0,
  demoAccountActive: async () => true,
}));
