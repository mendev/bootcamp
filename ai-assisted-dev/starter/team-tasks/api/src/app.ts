import Fastify, { type FastifyInstance } from 'fastify';
import { TaskStore, isStatus, validateNewTask, validatePatch } from './tasks.js';

interface ListQuery {
  status?: string;
  assignee?: string;
  page?: string;
  limit?: string;
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function buildApp(store: TaskStore = new TaskStore()): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/tasks', async (request, reply) => {
    const q = request.query as ListQuery;
    if (q.status !== undefined && !isStatus(q.status)) {
      return reply.code(400).send({ error: 'invalid status filter' });
    }
    return store.list({
      status: q.status,
      assignee: q.assignee,
      page: parsePositiveInt(q.page),
      limit: parsePositiveInt(q.limit),
    });
  });

  app.post('/api/tasks', async (request, reply) => {
    const result = validateNewTask(request.body);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    return reply.code(201).send(store.create(result.value));
  });

  app.patch('/api/tasks/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    const result = validatePatch(request.body);
    if (!result.ok) return reply.code(400).send({ error: result.error });
    const task = store.update(id, result.value);
    if (!task) return reply.code(404).send({ error: 'task not found' });
    return task;
  });

  app.delete('/api/tasks/:id', async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!store.remove(id)) return reply.code(404).send({ error: 'task not found' });
    return reply.code(204).send();
  });

  return app;
}
