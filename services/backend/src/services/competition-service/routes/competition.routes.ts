import { Request, Router } from 'express';
import { requireAuth } from '../../../shared/middleware/auth.middleware';
import { asyncHandler } from '../../../shared/middleware/error.middleware';
import { validateRequest } from '../../../shared/middleware/validation.middleware';
import { AuthenticatedRequest } from '../../../shared/types/auth.types';
import { competitionWrite } from '../repositories/competition.repository';
import * as schema from '../schemas/competition.schema';
import { act, Action } from '../services/actions.service';
import { getChallenge, list, send } from '../services/challenge.service';
import { record } from '../services/record.service';

export function endpoint(handler: (req: Request, user: number) => Promise<unknown>, status = 200) {
  return asyncHandler(async (req, res) => {
    const data = await handler(req, (req as AuthenticatedRequest).user!.id);
    res.status(status).json({ success: true, data });
  });
}

const router = Router();
const byId = validateRequest({ params: schema.params });

router.get('/teams/:id/record', requireAuth, byId, endpoint((req, user) => record(req.params.id, user)));
router.use('/challenges', requireAuth);
router.post('/challenges', validateRequest({ body: schema.challenge }),
  endpoint((req, user) => competitionWrite(user, trx => send(trx, user, req.body)), 201));

router.get('/challenges', validateRequest({ query: schema.filters }),
  asyncHandler(async (req, res) => {
    const filters = req.query as unknown as schema.Filters;
    const page = await list((req as AuthenticatedRequest).user!.id, filters);
    const { total, limit, offset, hasMore } = page.pagination;
    res.set('X-Total-Count', String(total));
    const url = new URL(req.originalUrl, req.protocol + '://' + req.get('host'));
    url.searchParams.set('limit', String(limit));
    const links: Record<string, string> = {};
    if (hasMore) {
      url.searchParams.set('offset', String(offset + limit));
      links.next = url.href;
    }
    if (offset > 0) {
      url.searchParams.set('offset', String(Math.max(0, offset - limit)));
      links.prev = url.href;
    }
    if (Object.keys(links).length) res.links(links);
    res.json(page);
  }));

router.get('/challenges/:id', byId, endpoint((req, user) => getChallenge(req.params.id, user)));

function change(action: (req: Request) => Action) {
  return endpoint((req, user) => competitionWrite(user, trx => act(trx, user, req.params.id, action(req))));
}

for (const type of ['accept', 'decline', 'cancel', 'result/confirm', 'result/dispute',
  'void-request', 'void-approve', 'reschedule/accept'] as const) {
  router.post('/challenges/:id/' + type, byId, change(() => ({ type })));
}
router.post('/challenges/:id/result', byId, validateRequest({ body: schema.result }),
  change(req => ({ type: 'result', score: req.body })));
router.post('/challenges/:id/reschedule', byId, validateRequest({ body: schema.reschedule }),
  change(req => ({ type: 'reschedule', proposed_at: req.body.proposed_at })));

export default router;
