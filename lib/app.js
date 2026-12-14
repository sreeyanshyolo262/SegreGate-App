import 'dotenv/config'; // must load before routes read process.env
import express from 'express';
import cors from 'cors';
import routes from './routes.js';

const app = express();
app.set('trust proxy', true);
app.use(cors());

// Text stays small. Two routes carry a photo instead, and parse their own body
// at a larger cap (see routes.js), so one big upload can't reach every endpoint.
const PHOTO_ROUTES = new Set(['/api/vision', '/api/collector/checks']);
const smallJson = express.json({ limit: '50kb' });
app.use((req, res, next) => (PHOTO_ROUTES.has(req.path) ? next() : smallJson(req, res, next)));

app.use('/api', routes);
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

export default app;
