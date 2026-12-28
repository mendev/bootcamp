export const STATUSES = ['todo', 'doing', 'done'] as const;
export type Status = (typeof STATUSES)[number];

export interface Task {
  id: number;
  title: string;
  status: Status;
  assignee: string | null;
  createdAt: string;
}

export interface NewTask {
  title: string;
  assignee?: string | null;
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'status' | 'assignee'>>;

export interface ListOptions {
  status?: Status;
  assignee?: string;
  page?: number;
  limit?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const MAX_TITLE_LENGTH = 120;

export function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

function validateTitle(title: unknown): Result<string> {
  if (typeof title !== 'string') return { ok: false, error: 'title must be a string' };
  const trimmed = title.trim();
  if (trimmed.length === 0) return { ok: false, error: 'title is required' };
  if (trimmed.length > MAX_TITLE_LENGTH) {
    return { ok: false, error: `title must be at most ${MAX_TITLE_LENGTH} characters` };
  }
  return { ok: true, value: trimmed };
}

function validateAssignee(assignee: unknown): Result<string | null> {
  if (assignee === undefined || assignee === null || assignee === '') return { ok: true, value: null };
  if (typeof assignee !== 'string') return { ok: false, error: 'assignee must be a string' };
  return { ok: true, value: assignee.trim().toLowerCase() };
}

export function validateNewTask(body: unknown): Result<NewTask> {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'body must be a JSON object' };
  const { title, assignee } = body as Record<string, unknown>;
  const t = validateTitle(title);
  if (!t.ok) return t;
  const a = validateAssignee(assignee);
  if (!a.ok) return a;
  return { ok: true, value: { title: t.value, assignee: a.value } };
}

export function validatePatch(body: unknown): Result<TaskPatch> {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'body must be a JSON object' };
  const input = body as Record<string, unknown>;
  const patch: TaskPatch = {};
  if ('title' in input) {
    const t = validateTitle(input.title);
    if (!t.ok) return t;
    patch.title = t.value;
  }
  if ('status' in input) {
    if (!isStatus(input.status)) return { ok: false, error: `status must be one of ${STATUSES.join(', ')}` };
    patch.status = input.status;
  }
  if ('assignee' in input) {
    const a = validateAssignee(input.assignee);
    if (!a.ok) return a;
    patch.assignee = a.value;
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: 'nothing to update' };
  return { ok: true, value: patch };
}

export class TaskStore {
  private tasks: Task[] = [];
  private nextId = 1;

  private readonly now: () => Date;

  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }

  create(input: NewTask): Task {
    const task: Task = {
      id: this.nextId++,
      title: input.title,
      status: 'todo',
      assignee: input.assignee ?? null,
      createdAt: this.now().toISOString(),
    };
    this.tasks.push(task);
    return task;
  }

  get(id: number): Task | undefined {
    return this.tasks.find((t) => t.id === id);
  }

  list(options: ListOptions = {}): Page<Task> {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));
    const filtered = this.tasks.filter(
      (t) =>
        (options.status === undefined || t.status === options.status) &&
        (options.assignee === undefined || t.assignee === options.assignee.toLowerCase()),
    );
    const start = (page - 1) * limit;
    return { items: filtered.slice(start, start + limit), total: filtered.length, page, limit };
  }

  update(id: number, patch: TaskPatch): Task | undefined {
    const task = this.get(id);
    if (!task) return undefined;
    Object.assign(task, patch);
    return task;
  }

  remove(id: number): boolean {
    const index = this.tasks.findIndex((t) => t.id === id);
    if (index === -1) return false;
    this.tasks.splice(index, 1);
    return true;
  }
}
