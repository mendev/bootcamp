import { buildApp } from './app.js';
import { TaskStore } from './tasks.js';

const store = new TaskStore();
store.create({ title: 'Write the onboarding guide', assignee: 'dana' });
store.create({ title: 'Fix the login redirect', assignee: 'omer' });
store.create({ title: 'Review the release checklist', assignee: null });

const app = buildApp(store);
const port = Number(process.env.PORT ?? 3000);

app
  .listen({ port, host: '127.0.0.1' })
  .then(() => console.log(`API listening on http://127.0.0.1:${port}`))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
