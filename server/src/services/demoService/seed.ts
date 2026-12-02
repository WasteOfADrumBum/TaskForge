import type { Types } from 'mongoose';
import { Agent } from '../../models/agentModel';
import { Goal } from '../../models/goalModel';
import { SavedJob } from '../../models/jobModel';
import { LearningItem } from '../../models/learningModel';
import { Resume } from '../../models/resumeModel';
import { Skill } from '../../models/skillModel';
import { Project } from '../../models/projectModel';
import { Task } from '../../models/taskModel';

// The sample workspace for "Try the demo" (KAN-87) and `npm run seed:demo`: tasks, projects, agents,
// goals, and a sample job search (skills, saved jobs, learning and a resume). All of it is made
// up; none of it comes from a real account, company or person.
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
    {
      title: 'Land a senior full-stack role',
      description: 'Three interviews this quarter, and one offer worth taking.',
      area: 'career',
      targetDate: dueInDays(60),
      owner,
    },
    {
      title: 'Get comfortable with Kubernetes',
      description: 'Finish the course and deploy one side project to a cluster.',
      area: 'learning',
      targetDate: dueInDays(30),
      owner,
    },
  ]);

  // A sample job search. Companies are invented and links are left empty, so nothing points at a
  // real employer or person. One application is past its follow-up date and one job asks for a
  // skill the sample profile lacks, so the Career and Learning pages show their suggestions.
  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  await Skill.insertMany(
    (
      [
        ['typescript', 'strong'],
        ['react', 'expert'],
        ['node-js', 'strong'],
        ['mongodb', 'working'],
        ['accessibility', 'strong'],
        ['ui-design', 'working'],
        ['ai-agents', 'learning'],
      ] as const
    ).map(([name, level]) => ({ name, level, owner })),
  );
  await SavedJob.insertMany([
    {
      title: 'Senior Full-Stack Engineer',
      company: 'Lumen Ridge Software (sample)',
      requiredSkills: ['typescript', 'react', 'node-js', 'kubernetes'],
      status: 'interviewing',
      notes: 'Sample data. Second-round interview next week; prepare a system design story.',
      statusChangedAt: daysAgo(3),
      owner,
    },
    {
      title: 'Frontend Engineer, Accessibility',
      company: 'Bluefin Health (sample)',
      requiredSkills: ['react', 'accessibility', 'typescript'],
      status: 'applied',
      notes: 'Sample data. Applied through the careers page; no reply yet.',
      statusChangedAt: daysAgo(16),
      owner,
    },
    {
      title: 'AI Product Engineer',
      company: 'Cedar & Pine Analytics (sample)',
      requiredSkills: ['ai-agents', 'typescript', 'python'],
      status: 'applied',
      notes: 'Sample data. Referred by a former teammate.',
      statusChangedAt: daysAgo(5),
      owner,
    },
    {
      title: 'Staff UI Engineer',
      company: 'Atlas Civic Tech (sample)',
      requiredSkills: ['react', 'ui-design', 'accessibility', 'design-systems'],
      status: 'saved',
      notes: 'Sample data. Fully remote; apply after updating the portfolio.',
      owner,
    },
    {
      title: 'Software Engineer II',
      company: 'Quarry Point Logistics (sample)',
      requiredSkills: ['java', 'spring'],
      status: 'rejected',
      notes: 'Sample data. They chose a Java specialist.',
      statusChangedAt: daysAgo(20),
      owner,
    },
  ]);
  await LearningItem.insertMany([
    {
      title: 'Kubernetes fundamentals course',
      skill: 'kubernetes',
      kind: 'course',
      status: 'in_progress',
      targetDate: dueInDays(21),
      notes: 'Sample data. Halfway through; next module covers deployments.',
      owner,
    },
    {
      title: 'Build a small agent that drafts release notes',
      skill: 'ai-agents',
      kind: 'project',
      status: 'planned',
      targetDate: dueInDays(30),
      owner,
    },
    {
      title: 'Inclusive Components (book)',
      skill: 'accessibility',
      kind: 'book',
      status: 'done',
      completedAt: daysAgo(10),
      owner,
    },
  ]);
  await Resume.insertMany([
    {
      headline: 'Full-stack engineer: React, TypeScript, Node.js, accessible UI',
      summary:
        'Sample resume. Seven years building web apps end to end, with a focus on accessible interfaces and AI-assisted workflows.',
      body: [
        'EXPERIENCE',
        'Senior Software Engineer, Example Co. (sample), 2022 to now',
        '- Led a React and TypeScript rebuild of the customer dashboard; page load time fell by 40%.',
        '- Brought the product to WCAG 2.2 AA and set up automated accessibility checks in CI.',
        '',
        'Software Engineer, Sample Studio (sample), 2019 to 2022',
        '- Built Node.js APIs on MongoDB for scheduling and billing.',
        '',
        'SKILLS',
        'TypeScript, React, Node.js, MongoDB, accessibility, UI design',
      ].join('\n'),
      owner,
    },
  ]);
};
