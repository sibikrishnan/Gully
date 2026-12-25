import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../../../shared/types/auth.types';
import { TeamRepository } from '../repositories/team.repository';

const teamRepository = new TeamRepository();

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
