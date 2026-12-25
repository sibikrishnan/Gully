import db from '../../../shared/database/connection';
import { CreateTeamData } from '../schemas/team.schema';

export class TeamRepository {
  async createTeam(data: CreateTeamData, captainId: number) {
    return db.transaction(async (trx) => {
      const [team] = await trx('teams')
        .insert({ ...data, captain_id: captainId })
        .onConflict(['sport_name', 'name'])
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
}
