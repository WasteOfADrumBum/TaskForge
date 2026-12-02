import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app';
import { AuditEvent } from '../src/models/auditEventModel';
import { Goal } from '../src/models/goalModel';
import { SavedJob } from '../src/models/jobModel';
import { LearningItem } from '../src/models/learningModel';
import { Resume } from '../src/models/resumeModel';
import { Skill } from '../src/models/skillModel';
import { Project } from '../src/models/projectModel';
import { Run } from '../src/models/runModel';
import { Task } from '../src/models/taskModel';
import { User } from '../src/models/userModel';
import { DEMO_SWEEP_GRACE_MS, DEMO_TTL_MS, sweepExpiredDemos } from '../src/services/demoService';

const parent = process.env.TEST_MONGO_URI;
if (
  !parent ||
  parent !== parent.trim() ||
  !/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/taskforge_qa_[a-zA-Z0-9_]{8,}$/.test(parent)
)
  throw new Error('Demo accounts require a fresh loopback QA namespace');

const realEmail = 'real-owner@taskforge-qa.example';
const realPassword = 'Synthetic real password 2026!';

beforeAll(async () => {
  await mongoose.connect(parent + '_demo', {
    serverSelectionTimeoutMS: 5000,
    autoCreate: false,
    autoIndex: false,
  });
  const db = mongoose.connection.db;
  if (!db || (await db.listCollections().toArray()).length)
    throw new Error('Refusing pre-existing demo collections');
  for (const model of [User, Task, Project, Goal]) {
    await model.createCollection();
    await model.createIndexes();
  }
});

afterAll(async () => {
  await mongoose.disconnect();
});

it('creates a seeded demo, then sweeps it and everything it owns, sparing real accounts', async () => {
  const registration = await request(app)
    .post('/api/auth/register')
    .send({ email: realEmail, password: realPassword });
  expect(registration.status).toBe(201);
  const realId = registration.body.user.id as string;
  await Task.create({ title: 'Real work', owner: realId });

  const started = await request(app).post('/api/auth/demo');
  expect(started.status).toBe(201);
  const token = started.body.token as string;
  const tasks = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`);
  expect(tasks.status).toBe(200);
  expect(tasks.body.tasks.length).toBeGreaterThanOrEqual(4);
  expect(JSON.stringify(tasks.body)).not.toContain('Real work');
  const demo = await User.findOne({ demoExpiresAt: { $type: 'date' } }).lean();
  expect(demo?.password).toBeUndefined();
  const demoId = demo!._id;

  // The sample job search is seeded for the demo too.
  for (const model of [SavedJob, Skill, LearningItem, Resume])
    expect(await model.collection.countDocuments({ owner: demoId })).toBeGreaterThan(0);

  // Append-only records the demo produced (written through the driver, as the run lifecycle does
  // its own audited writes); the sweep must remove them too.
  await Run.collection.insertOne({ owner: demoId, status: 'queued' });
  await AuditEvent.collection.insertOne({ owner: demoId, action: 'synthetic' });

  const later = new Date(Date.now() + DEMO_TTL_MS + DEMO_SWEEP_GRACE_MS + 60_000);
  await expect(sweepExpiredDemos(later)).resolves.toBe(1);
  expect(await User.exists({ _id: demoId })).toBeNull();
  for (const model of [Task, Project, Goal, Run, AuditEvent, SavedJob, Skill, LearningItem, Resume])
    expect(await model.collection.countDocuments({ owner: demoId })).toBe(0);

  // The real account and its data are untouched, and the demo token no longer works.
  expect(await User.exists({ _id: realId })).not.toBeNull();
  expect(await Task.countDocuments({ owner: realId })).toBe(1);
  const after = await request(app).get('/api/tasks').set('Authorization', `Bearer ${token}`);
  expect(after.status).toBe(401);
});
