import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { type Status, type Task, createTask, deleteTask, listTasks, updateStatus } from './api';
import { progressPercent, summarize } from './summary';

const NEXT: Record<Status, Status> = { todo: 'doing', doing: 'done', done: 'todo' };

export function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState<Status | ''>('');
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const page = await listTasks(filter || undefined);
      setTasks(page.items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAdd(event: FormEvent) {
    event.preventDefault();
    try {
      await createTask(title, assignee);
      setTitle('');
      setAssignee('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function onAdvance(task: Task) {
    await updateStatus(task.id, NEXT[task.status]);
    await load();
  }

  async function onDelete(task: Task) {
    await deleteTask(task.id);
    await load();
  }

  const summary = summarize(tasks);

  return (
    <main>
      <h1>Team Tasks</h1>
      <p aria-live="polite">
        {summary.total} tasks · {summary.done} done · {progressPercent(summary)}% complete
      </p>

      <form onSubmit={onAdd} aria-label="Add task">
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          Assignee
          <input value={assignee} onChange={(e) => setAssignee(e.target.value)} />
        </label>
        <button type="submit">Add task</button>
      </form>

      {error && <p role="alert">{error}</p>}

      <label>
        Show
        <select value={filter} onChange={(e) => setFilter(e.target.value as Status | '')}>
          <option value="">All</option>
          <option value="todo">To do</option>
          <option value="doing">Doing</option>
          <option value="done">Done</option>
        </select>
      </label>

      <ul aria-label="Tasks">
        {tasks.map((task) => (
          <li key={task.id}>
            <span className="title">{task.title}</span>
            <span className="meta">
              {task.status} · {task.assignee ?? 'unassigned'}
            </span>
            <button type="button" onClick={() => onAdvance(task)} aria-label={`Move ${task.title} to ${NEXT[task.status]}`}>
              → {NEXT[task.status]}
            </button>
            <button type="button" onClick={() => onDelete(task)} aria-label={`Delete ${task.title}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
