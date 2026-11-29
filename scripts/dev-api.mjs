import { serve } from '@hono/node-server';
import { app } from '../server/app.js';
serve(
  { fetch: app.fetch, hostname: '127.0.0.1', port: Number(process.env.API_PORT || 3001) },
  (info) => {
    console.log(`API ready at http://127.0.0.1:${info.port}`);
  },
);
