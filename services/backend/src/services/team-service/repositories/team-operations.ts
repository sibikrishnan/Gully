import { Knex } from 'knex';
import { AppError } from '../../../shared/middleware/error.middleware';

// Take user locks before team locks so account deletion cannot miss a new membership or invite.
export async function lockActiveUser(trx: Knex.Transaction, id: number) {
  const user = await trx('users').where({ id, status: 'active' }).forShare().first('id');
  if (!user) throw new AppError('User not found', 404);
}

// All roster changes and capacity checks serialize on the same team row.
export async function lockTeam(
  trx: Knex.Transaction, id: string, actor: number, access: 'read' | 'captain' | 'member' | 'invitation' = 'captain'
) {
  const query = trx('teams').where({ id }).whereNull('deleted_at');
  const team = await (access === 'read' ? query.forShare() : query.forUpdate()).first();
  if (!team) throw new AppError('Team not found', 404);
  if (!team.is_public && team.captain_id !== actor && access !== 'invitation') {
    const key = { team_id: id, user_id: actor };
    const member = await trx('team_members').where(key).first('id');
    if (!member && !await trx('team_invitations').where({ ...key, status: 'pending' }).first('id')) {
      throw new AppError('Team not found', 404);
    }
  }
  if (access === 'captain' && team.captain_id !== actor) {
    throw new AppError('Captain required', 403);
  }
  return team;
}

export async function memberCount(trx: Knex.Transaction, teamId: string) {
  const result = await trx('team_members').where({ team_id: teamId }).count('* as count').first();
  return Number(result?.count);
}

export async function changeCaptain(trx: Knex.Transaction, teamId: string, userId: number) {
  const members = trx('team_members').where({ team_id: teamId });
  await members.clone().where({ role: 'captain' }).update({ role: 'member' });
  const promoted = await members.where({ user_id: userId }).update({ role: 'captain' });
  if (!promoted) throw new AppError('Member not found', 404);
  const [team] = await trx('teams').where({ id: teamId })
    .update({ captain_id: userId, updated_at: trx.fn.now() }).returning('*');
  return team;
}

export async function archiveTeam(trx: Knex.Transaction, teamId: string) {
  await trx('teams').where({ id: teamId })
    .update({ deleted_at: trx.fn.now(), updated_at: trx.fn.now(), captain_id: null });
  await trx('team_invitations').where({ team_id: teamId, status: 'pending' })
    .update({ status: 'cancelled', updated_at: trx.fn.now() });
  await trx('team_members').where({ team_id: teamId }).del();
}
