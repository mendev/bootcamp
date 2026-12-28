export type Status = 'todo' | 'doing' | 'done';

export interface Task {
  id: number;
  title: string;
  status: Status;
  assignee: string | null;
  createdAt: string;
}

export interface TaskPage {
  items: Task[];
  total: number;
  page: number;
  limit: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `request failed with ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function listTasks(status?: Status): Promise<TaskPage> {
  const query = status ? `?status=${status}&limit=100` : '?limit=100';
  return request<TaskPage>(`/api/tasks${query}`);
}

export function createTask(title: string, assignee: string): Promise<Task> {
  return request<Task>('/api/tasks', { method: 'POST', body: JSON.stringify({ title, assignee }) });
}

export function updateStatus(id: number, status: Status): Promise<Task> {
  return request<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export function deleteTask(id: number): Promise<void> {
  return request<void>(`/api/tasks/${id}`, { method: 'DELETE' });
}
