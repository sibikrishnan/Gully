import { Router } from 'express';
import { requireAuth } from '../../../shared/middleware/auth.middleware';
import { validateRequest } from '../../../shared/middleware/validation.middleware';
import * as controller from '../controllers/team.controller';
import {
  createTeamSchema, idParams, listTeamsSchema, memberParams, updateTeamSchema, userBody,
} from '../schemas/team.schema';

const router = Router();

const validateId = validateRequest({ params: idParams });
const validateTarget = validateRequest({ params: idParams, body: userBody });

router.use(requireAuth);
router.post('/', validateRequest({ body: createTeamSchema }), controller.createTeam);
router.get('/', validateRequest({ query: listTeamsSchema }), controller.listTeams);
router.get('/:id', validateId, controller.getTeam);
router.patch('/:id', validateRequest({ params: idParams, body: updateTeamSchema }), controller.updateTeam);
router.delete('/:id', validateId, controller.deleteTeam);
router.post('/:id/invitations', validateTarget, controller.invite);
router.post('/:id/captain', validateTarget, controller.transferCaptain);
router.delete('/:id/members/:userId', validateRequest({ params: memberParams }), controller.removeMember);

export const invitationRoutes = Router();
invitationRoutes.use(requireAuth);
invitationRoutes.get('/', controller.pending);
invitationRoutes.post('/:id/accept', validateId, controller.accept);
invitationRoutes.post('/:id/decline', validateId, controller.decline);

export default router;
