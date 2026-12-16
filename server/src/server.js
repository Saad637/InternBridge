const env = require('./config/env');
const { connectDB } = require('./config/db');
const mongoose = require('mongoose');
const { createApp } = require('./app');
const { runStartupMigrations } = require('./config/migrations');

async function start() {
  await connectDB(env.mongoUri);
  // Which database we are using (never prints the password), so local vs Atlas is obvious.
  console.log(`MongoDB connected: ${mongoose.connection.host} / database "${mongoose.connection.name}"`); // eslint-disable-line no-console
  const changes = await runStartupMigrations();
  if (changes.droppedOldDeadlineIndex || changes.studentsMarkedCompleted) {
    console.log('Database updated:', changes); // eslint-disable-line no-console
  }
  const app = createApp();
  app.listen(env.port, () => {
    console.log(`InternBridge API running on http://localhost:${env.port}`); // eslint-disable-line no-console
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err.message); // eslint-disable-line no-console
  process.exit(1);
});
