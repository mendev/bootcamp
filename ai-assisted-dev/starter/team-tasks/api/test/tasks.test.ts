import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { TaskStore } from '../src/tasks.js';

function setup() {
  const store = new TaskStore(() => new Date('2026-01-01T00:00:00Z'));
  return { store, app: buildApp(store) };
}

describe('POST /api/tasks', () => {
  it('creates a task with status todo', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: '  Ship it ', assignee: 'Dana' } });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ id: 1, title: 'Ship it', status: 'todo', assignee: 'dana' });
  });

  it('rejects an empty title', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: '   ' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('title is required');
  });
});

describe('GET /api/tasks', () => {
  it('filters by status and assignee', async () => {
    const { app, store } = setup();
    store.create({ title: 'a', assignee: 'dana' });
    const b = store.create({ title: 'b', assignee: 'omer' });
    store.update(b.id, { status: 'done' });

    const done = await app.inject({ url: '/api/tasks?status=done' });
    expect(done.json().items.map((t: { title: string }) => t.title)).toEqual(['b']);

    const dana = await app.inject({ url: '/api/tasks?assignee=DANA' });
    expect(dana.json().total).toBe(1);
  });

  it('paginates', async () => {
    const { app, store } = setup();
    for (let i = 1; i <= 5; i++) store.create({ title: `task ${i}` });
    const res = await app.inject({ url: '/api/tasks?page=2&limit=2' });
    expect(res.json()).toMatchObject({ total: 5, page: 2, limit: 2 });
    expect(res.json().items.map((t: { title: string }) => t.title)).toEqual(['task 3', 'task 4']);
  });

  it('rejects an unknown status filter', async () => {
    const { app } = setup();
    const res = await app.inject({ url: '/api/tasks?status=blocked' });
    expect(res.statusCode).toBe(400);
  });
});

describe('PATCH and DELETE /api/tasks/:id', () => {
  it('updates the status', async () => {
    const { app, store } = setup();
    const t = store.create({ title: 'x' });
    const res = await app.inject({ method: 'PATCH', url: `/api/tasks/${t.id}`, payload: { status: 'doing' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('doing');
  });

  it('returns 404 for a missing task', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'DELETE', url: '/api/tasks/99' });
    expect(res.statusCode).toBe(404);
  });
});
