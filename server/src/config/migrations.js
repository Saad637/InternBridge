// Small, safe database updates that run every time the server starts.
// Each one is idempotent: running it again changes nothing, and none of them deletes data.
const mongoose = require('mongoose');

// Deadlines used to have a unique index on (docType, program, weekNo), which made a second
// deadline for the same document fail with "That docType is already in use". The schema no
// longer declares it, but MongoDB keeps an index until it is dropped. Only the index goes:
// every deadline and every submission stays as it is.
const OLD_DEADLINE_INDEX = 'docType_1_program_1_weekNo_1';

async function dropOldDeadlineIndex() {
  const collection = mongoose.connection.collection('deadlines');
  let indexes = [];
  try {
    indexes = await collection.indexes();
  } catch {
    return false; // the collection does not exist yet
  }
  const old = indexes.find((i) => i.name === OLD_DEADLINE_INDEX && i.unique);
  if (!old) return false;
  await collection.dropIndex(OLD_DEADLINE_INDEX);
  await mongoose.model('Deadline').createIndexes(); // the same fields again, without "unique"
  return true;
}

// A student whose marks the Internship Incharge has released has finished the internship.
// Older databases released marks before the "completed" status existed.
async function markReleasedStudentsCompleted() {
  const Result = mongoose.model('Result');
  const StudentProfile = mongoose.model('StudentProfile');
  const released = await Result.distinct('student', { released: true });
  if (!released.length) return 0;
  const res = await StudentProfile.updateMany({ _id: { $in: released }, internshipStatus: { $ne: 'completed' } }, { internshipStatus: 'completed' });
  return res.modifiedCount;
}

async function runStartupMigrations() {
  require('../models'); // make sure every model is registered
  const dropped = await dropOldDeadlineIndex();
  const completed = await markReleasedStudentsCompleted();
  return { droppedOldDeadlineIndex: dropped, studentsMarkedCompleted: completed };
}

module.exports = { runStartupMigrations, dropOldDeadlineIndex, markReleasedStudentsCompleted, OLD_DEADLINE_INDEX };
