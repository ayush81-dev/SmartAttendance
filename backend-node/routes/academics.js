const { Router } = require('express');
const { saveCohort, sessionData, importStudents } = require('../academics');
const { adminOnly } = require('../auth');
const { overview } = require('../classes');
const { manageStudents } = require('../students');
const { timetable, changePlan } = require('../timetable');

function academicRoutes({ db, clock }) {
  const router = Router();

  router.get('/session', async (req, res) => res.json(await sessionData(db, req.staff, clock().date)));
  router.get('/admin/overview', adminOnly, async (req, res) => res.json(await overview(db, req.query.cohortId, clock())));
  router.post('/cohorts', adminOnly, async (req, res) => res.json(await saveCohort(db, req.body || {})));

  router.post('/admin/students', adminOnly, async (req, res) =>
    res.json(await manageStudents(db, req.body || {}, clock().date)));
  router.post('/import-students', adminOnly, async (req, res) => res.json(await importStudents(db, req.body || {})));

  router.get('/timetable', async (req, res) => res.json(await timetable(db, req.staff, req.query.cohortId)));
  router.post('/timetable', adminOnly, async (req, res) => res.json(await changePlan(db, req.body)));

  return router;
}

module.exports = { academicRoutes };
