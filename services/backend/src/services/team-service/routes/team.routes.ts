import { Router } from 'express';
import { requireAuth } from '../../../shared/middleware/auth.middleware';
import { validateRequest } from '../../../shared/middleware/validation.middleware';
import { createTeam } from '../controllers/team.controller';
import { createTeamSchema } from '../schemas/team.schema';

const router = Router();

router.post('/', requireAuth, validateRequest({ body: createTeamSchema }), createTeam);

export default router;
