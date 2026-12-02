import { Agent } from '../../models/agentModel';
import { Goal } from '../../models/goalModel';
import { SavedJob } from '../../models/jobModel';
import { LearningItem } from '../../models/learningModel';
import { Project } from '../../models/projectModel';
import { Resume } from '../../models/resumeModel';
import { Skill } from '../../models/skillModel';
import { Task } from '../../models/taskModel';
import { seedDemoWorkspace } from './seed';

const owner = '0123456789abcdef01234567';
const models = [Project, Agent, Task, Goal, Skill, SavedJob, LearningItem, Resume];

describe('demo sample workspace', () => {
  const inserted = new Map<string, Record<string, unknown>[]>();
  beforeEach(() => {
    inserted.clear();
    for (const model of models)
      jest.spyOn(model, 'insertMany').mockImplementation((async (
        docs: Record<string, unknown>[],
      ) => {
        inserted.set(model.modelName, docs);
        return docs.map((doc) => new model(doc));
      }) as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it('seeds a sample job search that passes every model’s validation', async () => {
    const now = new Date('2026-12-02T15:00:00Z');
    await seedDemoWorkspace(owner, now);
    for (const model of models) {
      const docs = inserted.get(model.modelName) ?? [];
      expect(docs.length).toBeGreaterThan(0);
      for (const doc of docs) expect(new model(doc).validateSync()).toBeUndefined();
    }
    const jobs = inserted.get('SavedJob')!;
    // Every company is marked as a sample and no job links anywhere.
    expect(jobs.every((job) => String(job.company).endsWith('(sample)') && !job.url)).toBe(true);
    // One application is past its 14-day follow-up, and one job needs a skill the profile lacks.
    expect(
      jobs.some(
        (job) =>
          job.status === 'applied' &&
          now.getTime() - (job.statusChangedAt as Date).getTime() > 14 * 86400000,
      ),
    ).toBe(true);
    const skills = new Set(inserted.get('Skill')!.map((skill) => skill.name));
    expect(
      jobs.some((job) => (job.requiredSkills as string[]).some((name) => !skills.has(name))),
    ).toBe(true);
    expect(inserted.get('Goal')!.map((goal) => goal.area)).toEqual([
      'general',
      'career',
      'learning',
    ]);
  });
});
