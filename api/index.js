import { getRequestListener } from '@hono/node-server';
import { app } from '../server/app.js';

// One Node serverless function, shared with the local development server.
export default getRequestListener(app.fetch);
