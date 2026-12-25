import db from '../../../shared/database/connection';
import { AppError } from '../../../shared/middleware/error.middleware';
import { lockActiveUser, lockTeam, memberCount } from './team-operations';

export class InvitationRepository {
  async invite(teamId: string, actor: number, userId: number) {
    return db.transaction(async trx => {
      await lockActiveUser(trx, userId);
      await lockTeam(trx, teamId, actor);
      const key = { team_id: teamId, user_id: userId };
      if (await trx('team_members').where(key).first('id')) {
        throw new AppError('Already a member', 409);
      }
      const [invitation] = await trx('team_invitations').insert(key)
        .onConflict().ignore().returning('*');
      if (!invitation) throw new AppError('Invitation already pending', 409);
      return invitation;
    });
  }

  async pending(userId: number) {
    return db('team_invitations as i').join('teams as t', 't.id', 'i.team_id')
      .where({ 'i.user_id': userId, 'i.status': 'pending' }).whereNull('t.deleted_at')
      .select('i.*', 't.name as team_name', 't.sport_name').orderBy('i.created_at', 'desc');
  }

  async respond(id: string, userId: number, status: 'accepted' | 'declined') {
    return db.transaction(async trx => {
      await lockActiveUser(trx, userId);
      const invite = await trx('team_invitations').where({ id }).first();
      if (!invite) throw new AppError('Invitation not found', 404);
      const team = await lockTeam(trx, invite.team_id, userId, 'invitation');
      if (invite.user_id !== userId) throw new AppError('Only the invited user can respond', 403);

      // Recheck pending status after waiting for the team lock. A full team rolls this update back.
      const [updated] = await trx('team_invitations').where({ id, status: 'pending' })
        .update({ status, updated_at: trx.fn.now() }).returning('*');
      if (!updated) throw new AppError('Invitation already resolved', 409);
      if (status === 'accepted') {
        if (await memberCount(trx, team.id) >= team.max_members) {
          throw new AppError('Team is full', 409);
        }
        await trx('team_members').insert({ team_id: team.id, user_id: userId });
      }
      return updated;
    });
  }
}
