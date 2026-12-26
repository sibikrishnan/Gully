import { Router } from 'express';
import { requireAuth } from '../../../shared/middleware/auth.middleware';
import { validateRequest } from '../../../shared/middleware/validation.middleware';
import { competitionWrite } from '../repositories/competition.repository';
import { entry, league, params } from '../schemas/competition.schema';
import { findLeague, membership, readSeason, start } from '../services/league.service';
import { endpoint } from './competition.routes';

const router = Router();
router.use(requireAuth);
router.post('/', validateRequest({ body: league }), endpoint((req, user) =>
  competitionWrite(user, async trx => {
    const [created] = await trx('leagues').insert({ ...req.body, organiser_id: user }).returning('*');
    return created;
  }), 201));

router.use('/:id', validateRequest({ params }));
router.get('/:id', endpoint(req => findLeague(req.params.id)));
router.get('/:id/fixtures', endpoint(req => readSeason(req.params.id, false)));
router.get('/:id/standings', endpoint(req => readSeason(req.params.id, true)));
router.post('/:id/start', endpoint((req, user) =>
  competitionWrite(user, trx => start(trx, user, req.params.id))));

for (const action of ['teams', 'withdraw']) {
  const join = action === 'teams';
  router.post('/:id/' + action, validateRequest({ body: entry }),
    endpoint((req, user) => competitionWrite(user, trx =>
      membership(trx, user, req.params.id, req.body.team_id, join)), join ? 201 : 200));
}

export default router;
