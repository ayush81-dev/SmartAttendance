const path = require('node:path');
const { connect, checkSchema } = require('./config/db');
const { schoolClock } = require('./register');
const { createApp } = require('./app');

async function start() {
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
  const clock = schoolClock(process.env.ATTENDANCE_TZ);
  const db = connect(process.env);
  try {
    await checkSchema(db);
    const app = createApp({ db, clock });
    const port = Number(process.env.PORT || 3000);
    const host = process.env.CONTAINER_MODE === '1' ? '0.0.0.0' : '127.0.0.1';
    app.listen(port, host, error => {
      if (error) {
        console.error('Could not open server port:', error.code);
        process.exitCode = 1;
        return db.end();
      }
      console.log(`SmartAttendance is running at http://127.0.0.1:${port}`);
    });
  } catch (error) {
    await db.end();
    throw error;
  }
}

start().catch(error => {
  console.error('Startup failed:', error.code || error.message);
  process.exitCode = 1;
});
