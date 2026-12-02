import 'dotenv/config';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { Agent } from '../models/agentModel';
import { Goal } from '../models/goalModel';
import { Project } from '../models/projectModel';
import { Task } from '../models/taskModel';
import { User } from '../models/userModel';
import { requireEnv } from '../config/env';
import { seedDemoWorkspace } from '../services/demoService/seed';

const seedDemo = async () => {
  const mongoUri = requireEnv('MONGO_URI');
  const email = requireEnv('DEMO_EMAIL').toLowerCase();
  const password = requireEnv('DEMO_PASSWORD');

  await mongoose.connect(mongoUri);

  let user = await User.findOne({ email });

  if (!user) {
    user = await User.create({ email, password: await bcrypt.hash(password, 10) });
  } else {
    user.password = await bcrypt.hash(password, 10);
    await user.save();
  }

  await Task.deleteMany({ owner: user._id });
  await Project.deleteMany({ owner: user._id });
  await Agent.deleteMany({ owner: user._id });
  await Goal.deleteMany({ owner: user._id });

  await seedDemoWorkspace(user._id);

  console.log('Demo workspace seeded for ' + email);
  await mongoose.disconnect();
};

seedDemo().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exit(1);
});
