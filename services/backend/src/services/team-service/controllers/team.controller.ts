import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../../../shared/types/auth.types';
import { TeamRepository } from '../repositories/team.repository';
import { InvitationRepository } from '../repositories/invitation.repository';
import { AppError, asyncHandler } from '../../../shared/middleware/error.middleware';
import { TeamFilters } from '../schemas/team.schema';
import { buildLinkHeader, PaginationService } from '../../user-service/services/pagination.service';

const teamRepository = new TeamRepository();
const invitations = new InvitationRepository();
const pagination = new PaginationService();

function teamAction(action: (req: Request, actor: number) => Promise<unknown>, status = 200) {
  return asyncHandler(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    if (!user) throw new AppError('Authentication required', 401);
    try {
      const data = await action(req, user.id);
      if (status === 204) res.status(204).send();
      else res.status(status).json({ success: true, data });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new AppError('Duplicate team name or membership', 409);
      }
      if (error instanceof AppError) throw error;
      console.error('Team action failed', error);
      throw new AppError('Internal server error', 500);
    }
  });
}

export const listTeams = asyncHandler(async (req, res) => {
  const params = req.query as unknown as TeamFilters;
  const { limit, offset } = params;
  const { data, total } = await teamRepository.listTeams(params);
  const result = pagination.paginateResults(data, total, limit, offset);
  res.setHeader('X-Total-Count', total.toString());
  const url = `${req.protocol}://${req.get('host')}${req.baseUrl}`;
  const links = buildLinkHeader(url, params, result.pagination.hasMore, offset, limit);
  if (links) res.setHeader('Link', links);
  res.json(result);
});

export const getTeam = teamAction((req, actor) => teamRepository.getTeam(req.params.id, actor));
export const updateTeam = teamAction((req, actor) =>
  teamRepository.updateTeam(req.params.id, actor, req.body));
export const deleteTeam = teamAction((req, actor) => teamRepository.deleteTeam(req.params.id, actor), 204);
export const removeMember = teamAction((req, actor) =>
  teamRepository.removeMember(req.params.id, actor, Number(req.params.userId)), 204);
export const transferCaptain = teamAction((req, actor) =>
  teamRepository.transferCaptain(req.params.id, actor, req.body.user_id));
export const invite = teamAction((req, actor) =>
  invitations.invite(req.params.id, actor, req.body.user_id), 201);
export const pending = teamAction((_req, actor) => invitations.pending(actor));
export const accept = teamAction((req, actor) => invitations.respond(req.params.id, actor, 'accepted'));
export const decline = teamAction((req, actor) => invitations.respond(req.params.id, actor, 'declined'));

export async function createTeam(req: Request, res: Response): Promise<void> {
  const { user } = req as AuthenticatedRequest;
  if (!user) {
    res.status(401).json({ success: false, error: 'Authentication required' });
    return;
  }

  try {
    const result = await teamRepository.createTeam(req.body, user.id);
    if (!result) {
      res.status(409).json({ success: false, error: 'Team name already exists for this sport' });
      return;
    }

    res.status(201).json({ success: true, data: result });
  } catch (error) {
    console.error('Error creating team:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}
