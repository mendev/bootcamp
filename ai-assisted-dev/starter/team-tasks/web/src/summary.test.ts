import { describe, expect, it } from 'vitest';
import type { Task } from './api';
import { progressPercent, summarize } from './summary';

const task = (id: number, status: Task['status']): Task => ({
  id,
  title: `t${id}`,
  status,
  assignee: null,
  createdAt: '2026-01-01T00:00:00Z',
});

describe('summarize', () => {
  it('counts tasks by status', () => {
    const s = summarize([task(1, 'todo'), task(2, 'done'), task(3, 'done')]);
    expect(s).toEqual({ todo: 1, doing: 0, done: 2, total: 3 });
  });

  it('reports progress as a whole percentage', () => {
    expect(progressPercent(summarize([task(1, 'done'), task(2, 'todo'), task(3, 'todo')]))).toBe(33);
    expect(progressPercent(summarize([]))).toBe(0);
  });
});
