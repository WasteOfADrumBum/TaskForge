import type { Types } from 'mongoose';
import { Agent } from '../../models/agentModel';
import { Goal } from '../../models/goalModel';
import { Project } from '../../models/projectModel';
import { Task } from '../../models/taskModel';

// The sample workspace for "Try the demo" (KAN-87) and `npm run seed:demo`. All of it is made up;
// none of it comes from a real account.
export const seedDemoWorkspace = async (owner: Types.ObjectId | string, now = new Date()) => {
  // Due dates are calendar dates stored as UTC midnight, the same shape the task form produces,
  // so the client shows the intended day in every time zone.
  const dueInDays = (days: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  };

  const [launch, operations] = await Project.insertMany([
    {
      name: 'TaskForge v2 launch',
      description: 'Ship the v2 command center and verify it in production.',
      status: 'active',
      owner,
    },
    {
      name: 'Platform operations',
      description: 'Keep the API, database, and integrations healthy.',
      status: 'active',
      owner,
    },
  ]);

  // Agent definitions only. Nothing runs them until the visitor starts a run, which defaults to
  // simulation (canned output, no model).
  const [scout, scribe] = await Agent.insertMany([
    {
      name: 'Scout',
      role: 'Research assistant',
      description: 'Gathers sources and summarizes findings for a task.',
      status: 'active',
      skills: ['research', 'analysis'],
      permissions: ['task.read', 'project.read', 'artifact.draft'],
      owner,
    },
    {
      name: 'Scribe',
      role: 'Documentation writer',
      description: 'Drafts release notes and technical documentation for review.',
      status: 'paused',
      skills: ['documentation', 'software-development'],
      permissions: ['task.read', 'artifact.draft'],
      owner,
    },
  ]);

  await Task.insertMany([
    {
      title: 'Review product roadmap',
      description: 'Prioritize the next TaskForge milestone and capture follow-up work.',
      status: 'in-progress',
      priority: 'high',
      dueDate: dueInDays(1),
      project: launch._id,
      assigneeType: 'user',
      owner,
    },
    {
      title: 'Prepare sprint planning notes',
      description: 'Turn open work into an actionable plan for the next sprint.',
      status: 'todo',
      priority: 'medium',
      dueDate: dueInDays(7),
      assigneeType: 'agent',
      assigneeAgent: scout._id,
      owner,
    },
    {
      title: 'Close completed launch checklist',
      description: 'Verify completed items and archive anything no longer needed.',
      status: 'done',
      priority: 'low',
      dueDate: null,
      project: launch._id,
      assigneeType: 'agent',
      assigneeAgent: scribe._id,
      owner,
    },
    {
      title: 'Resolve overdue API follow-up',
      description: 'Review the outstanding API integration issue and document the resolution.',
      status: 'todo',
      priority: 'high',
      dueDate: dueInDays(-1),
      project: operations._id,
      owner,
    },
    {
      title: 'Draft release notes for v2',
      description: 'Summarize what changed for users, with links to the new pages.',
      status: 'todo',
      priority: 'medium',
      dueDate: dueInDays(3),
      project: launch._id,
      assigneeType: 'agent',
      assigneeAgent: scribe._id,
      owner,
    },
  ]);

  await Goal.insertMany([
    {
      title: 'Launch TaskForge v2',
      description: 'Every launch task done and verified in production.',
      area: 'general',
      targetDate: dueInDays(14),
      owner,
    },
  ]);
};
