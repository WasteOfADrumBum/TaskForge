import * as os from 'node:os';
import mongoose from 'mongoose';

// Never load .env or use the application's database configuration in this suite.
process.env.JWT_SECRET = 'taskforge-integration-test-secret';
delete process.env.MONGO_URI;

// MongoDB driver 7.6+ loads `os` for its handshake metadata through a dynamic import(). In Jest's
// CommonJS module registry that import rejects silently, and the server then refuses every
// connection with "Missing required sub-document 'driver' in the client metadata document".
// Hand the driver `os` directly for this suite only; the app and scripts run in plain Node and
// are unaffected. Upstream: NODE-7832 (mongodb/node-mongodb-native#5059). Recheck on each driver
// bump and delete this shim once a release includes the fix.
const connect = mongoose.connect.bind(mongoose);
mongoose.connect = ((uri: string, options: mongoose.ConnectOptions = {}) =>
  connect(uri, { ...options, runtimeAdapters: { os } })) as typeof mongoose.connect;
