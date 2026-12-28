import type { Status, Task } from './api';

export type Summary = Record<Status, number> & { total: number };

export function summarize(tasks: Task[]): Summary {
  const summary: Summary = { todo: 0, doing: 0, done: 0, total: tasks.length };
  for (const task of tasks) summary[task.status] += 1;
  return summary;
}

export function progressPercent(summary: Summary): number {
  if (summary.total === 0) return 0;
  return Math.round((summary.done / summary.total) * 100);
}
