import express from 'express';
import { config } from './config.js';
import { createRouter } from './routes.js';

const HOST = '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use(createRouter());

app.listen(config.port, HOST, () => {
  console.log(`Agent Office escuchando en http://${HOST}:${config.port}`);
});
