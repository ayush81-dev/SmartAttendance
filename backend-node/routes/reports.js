const { Router } = require('express');
const { leaves, changeLeave } = require('../academics');
const { report } = require('../classes');

function reportRoutes({ db, clock }) {
  const router = Router();

  router.get('/leave', async (req, res) => res.json(await leaves(db, req.staff, req.query)));
  router.post('/leave', async (req, res) => res.json(await changeLeave(db, req.staff, req.body || {}, clock())));
  router.get('/eligibility', async (req, res) => res.json(await report(db, req.staff, req.query, true)));
  router.get('/report', async (req, res) => res.json(await report(db, req.staff, req.query)));

  return router;
}

module.exports = { reportRoutes };
