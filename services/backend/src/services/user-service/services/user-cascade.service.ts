import db from '../../../shared/database/connection';
import { withdraw } from '../../competition-service/services/league.service';
import { involving } from '../../competition-service/repositories/competition.repository';
import { Knex } from 'knex';

/**
 * UserCascadeService
 * Handles cascade effects when a user is deleted
 * Manages team removal, captain transfer, challenge cancellation, and stats archival
 */
export class UserCascadeService {
  /**
   * Main cascade handler for user deletion
   * Orchestrates all cascade operations in proper order
   * @param userId - User ID to cascade delete
   */
  async handleUserDeletionCascade(userId: number, connection: Knex = db): Promise<void> {
    if (!userId || userId <= 0) {
      throw new Error('Invalid user ID');
    }

    try {
      // Use transaction to ensure atomicity
      await connection.transaction(async (trx) => {
        // Wait for in-flight competition writes before changing ownership.
        await trx.raw('LOCK TABLE teams IN SHARE ROW EXCLUSIVE MODE');
        await this.archiveUserStats(userId, trx);
        await this.removeFromTeams(userId, trx);
        await this.transferLeagues(userId, trx);
        await this.clearUserSports(userId, trx);
        await this.removeFromPickleballLeagues(userId, trx);
        await this.removeFromPaddleTournaments(userId, trx);
      });
    } catch (error) {
      console.error('Error in handleUserDeletionCascade:', error);
      throw error;
    }
  }

  async removeFromTeams(userId: number, connection: Knex = db): Promise<void> {
    await connection.transaction(async trx => {
      await this.transferCaptaincy(userId, trx);
      await trx('team_members').where({ user_id: userId }).delete();
    });
  }

  async transferCaptaincy(userId: number, connection: Knex = db): Promise<void> {
    await connection.transaction(async trx => {
      const teams = await trx('teams').where({ captain_id: userId }).pluck('id');
      for (const team_id of teams) {
        const members = trx('team_members').where({ team_id });
        const successor = await members.clone().whereNot({ user_id: userId })
          .orderBy(['joined_at', 'user_id']).first();
        await trx('teams').where({ id: team_id }).update({ captain_id: successor?.user_id ?? null });
        await members.clone().where({ role: 'captain' }).update({ role: 'member' });
        if (successor) {
          await members.where({ id: successor.id }).update({ role: 'captain' });
        } else {
          // Keep the team as a historical opponent for record and rating replay.
          await involving(trx('challenges'), [team_id]).whereIn('status', ['pending', 'accepted'])
            .update({ status: 'cancelled' });
          const leagues = await trx('league_teams').where({ team_id, withdrawn: false }).pluck('league_id');
          for (const leagueId of leagues) await withdraw(trx, leagueId, team_id);
        }
      }
    });
  }

  private async transferLeagues(userId: number, trx: Knex.Transaction) {
    const leagues = await trx('leagues').where({ organiser_id: userId }).pluck('id');
    for (const id of leagues) {
      const first = await trx('league_teams as lt').join('teams as t', 't.id', 'lt.team_id')
        .where({ 'lt.league_id': id, 'lt.withdrawn': false }).whereNotNull('t.captain_id')
        .orderBy(['lt.joined_at', 'lt.id']).first('t.captain_id');
      await trx('leagues').where({ id }).update(first
        ? { organiser_id: first.captain_id }
        : { organiser_id: null, status: 'cancelled' });
    }
  }

  /**
   * Archive user statistics before deletion
   * Moves stats to archive table for historical records
   * @param userId - User ID
   * @param trx - Optional transaction
   */
  async archiveUserStats(userId: number, trx?: Knex.Transaction): Promise<void> {
    const query = trx || db;

    try {
      // Check if user_stats table exists first (avoid transaction abort)
      const tableExists = await query.raw(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables
          WHERE table_schema = 'public'
          AND table_name = 'user_stats'
        )
      `);

      if (!tableExists.rows[0].exists) {
        console.log('Stats tables not yet created - skipping stats archival');
        return;
      }

      // Get user stats
      const stats = await query('user_stats')
        .select('*')
        .where({ user_id: userId })
        .first();

      if (stats) {
        // Check if archive table exists
        const archiveTableExists = await query.raw(`
          SELECT EXISTS (
            SELECT FROM information_schema.tables
            WHERE table_schema = 'public'
            AND table_name = 'user_stats_archive'
          )
        `);

        if (!archiveTableExists.rows[0].exists) {
          console.log('Stats archive table not yet created - skipping stats archival');
          return;
        }

        // Insert into archive table
        await query('user_stats_archive').insert({
          ...stats,
          archived_at: new Date(),
        });

        // Delete from active stats
        await query('user_stats').where({ user_id: userId }).delete();
      }
    } catch (error: any) {
      // If tables don't exist yet (early development), log but don't fail
      if (error.code === '42P01') {
        console.log('Stats tables not yet created - skipping stats archival');
        return;
      }
      throw error;
    }
  }

  /**
   * Clear user sports associations
   * @param userId - User ID
   * @param trx - Optional transaction
   */
  async clearUserSports(userId: number, trx?: Knex.Transaction): Promise<void> {
    const query = trx || db;

    try {
      await query('user_sports').where({ user_id: userId }).delete();
    } catch (error: any) {
      // If tables don't exist yet (early development), log but don't fail
      if (error.code === '42P01') {
        console.log('User sports table not yet created - skipping sports clearing');
        return;
      }
      throw error;
    }
  }

  /**
   * Remove user from pickleball leagues
   * @param userId - User ID
   * @param trx - Optional transaction
   */
  async removeFromPickleballLeagues(userId: number, trx?: Knex.Transaction): Promise<void> {
    const query = trx || db;

    try {
      // Check if table exists first (avoid transaction abort)
      const tableExists = await query.raw(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables
          WHERE table_schema = 'public'
          AND table_name = 'pickleball_league_members'
        )
      `);

      if (!tableExists.rows[0].exists) {
        console.log('Pickleball league tables not yet created - skipping league removal');
        return;
      }

      await query('pickleball_league_members')
        .where({ user_id: userId })
        .delete();
    } catch (error: any) {
      // If tables don't exist yet (early development), log but don't fail
      if (error.code === '42P01') {
        console.log('Pickleball league tables not yet created - skipping league removal');
        return;
      }
      throw error;
    }
  }

  /**
   * Remove user from paddle tournaments
   * @param userId - User ID
   * @param trx - Optional transaction
   */
  async removeFromPaddleTournaments(userId: number, trx?: Knex.Transaction): Promise<void> {
    const query = trx || db;

    try {
      // Check if table exists first (avoid transaction abort)
      const tableExists = await query.raw(`
        SELECT EXISTS (
          SELECT FROM information_schema.tables
          WHERE table_schema = 'public'
          AND table_name = 'paddle_tournament_participants'
        )
      `);

      if (!tableExists.rows[0].exists) {
        console.log('Paddle tournament tables not yet created - skipping tournament removal');
        return;
      }

      await query('paddle_tournament_participants')
        .where({ user_id: userId })
        .delete();
    } catch (error: any) {
      // If tables don't exist yet (early development), log but don't fail
      if (error.code === '42P01') {
        console.log('Paddle tournament tables not yet created - skipping tournament removal');
        return;
      }
      throw error;
    }
  }
}
