import db from '../../../shared/database/connection';
import { AppError } from '../../../shared/middleware/error.middleware';
import { CreateTeamData, TeamChanges, TeamFilters } from '../schemas/team.schema';
import { archiveTeam, changeCaptain, lockActiveUser, lockTeam, memberCount } from './team-operations';

export class TeamRepository {
  async createTeam(data: CreateTeamData, captainId: number) {
    return db.transaction(async (trx) => {
      await lockActiveUser(trx, captainId);
      const [team] = await trx('teams')
        .insert({ ...data, captain_id: captainId })
        .onConflict(db.raw('(sport_name, name) WHERE deleted_at IS NULL'))
        .ignore()
        .returning('*');

      if (!team) {
        return null;
      }

      const [captain] = await trx('team_members')
        .insert({ team_id: team.id, user_id: captainId, role: 'captain' })
        .returning('*');

      return { team, captain };
    });
  }

  async getTeam(id: string, userId: number) {
    return db.transaction(async trx => {
      const team = await trx('teams').where({ id }).whereNull('deleted_at').forShare().first();
      if (!team) throw new AppError('Team not found', 404);
      const members = await trx('team_members as m').join('users as u', 'u.id', 'm.user_id')
        .where('m.team_id', id).orderBy(['m.joined_at', 'm.user_id'])
        .select('m.user_id', 'm.role', 'm.joined_at', 'u.username', 'u.full_name',
          'u.profile_image_url', 'u.skill_level');
      if (!team.is_public && !members.some(member => member.user_id === userId)) {
        const invite = await trx('team_invitations')
          .where({ team_id: id, user_id: userId, status: 'pending' }).first('id');
        if (!invite) throw new AppError('Team not found', 404);
      }
      return { team, members };
    });
  }

  async listTeams({ sport_name, location_city, limit, offset }: TeamFilters) {
    const teams = db('teams').whereNull('deleted_at').where({ is_public: true });
    if (sport_name) teams.where({ sport_name });
    if (location_city) teams.whereRaw('lower(location_city) = lower(?)', [location_city]);
    const count = await teams.clone().count('* as total').first();
    const data = await teams.select('teams.*', db.raw(
      '(SELECT count(*)::int FROM team_members WHERE team_id = teams.id) AS member_count'
    )).orderBy(['name', 'id']).limit(limit).offset(offset);
    return { data, total: Number(count?.total) };
  }

  async updateTeam(id: string, userId: number, changes: TeamChanges) {
    return db.transaction(async trx => {
      await lockTeam(trx, id, userId);
      if (changes.max_members !== undefined && changes.max_members < await memberCount(trx, id)) {
        throw new AppError('Capacity below current roster size', 409);
      }
      const [team] = await trx('teams').where({ id })
        .update({ ...changes, updated_at: trx.fn.now() }).returning('*');
      return team;
    });
  }

  async deleteTeam(id: string, userId: number) {
    await db.transaction(async trx => {
      await lockTeam(trx, id, userId);
      await archiveTeam(trx, id);
    });
  }

  async removeMember(id: string, actor: number, target: number) {
    await db.transaction(async trx => {
      const team = await lockTeam(trx, id);
      if (actor !== target && actor !== team.captain_id) throw new AppError('Captain required', 403);
      if (target === team.captain_id) throw new AppError('Transfer captaincy before leaving', 409);
      const removed = await trx('team_members').where({ team_id: id, user_id: target }).del();
      if (!removed) throw new AppError('Member not found', 404);
    });
  }

  async transferCaptain(id: string, actor: number, target: number) {
    return db.transaction(async trx => {
      await lockTeam(trx, id, actor);
      if (actor === target) throw new AppError('Already captain', 409);
      return changeCaptain(trx, id, target);
    });
  }
}
