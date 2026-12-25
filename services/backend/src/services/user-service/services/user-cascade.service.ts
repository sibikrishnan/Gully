import db from '../../../shared/database/connection';
import { Knex } from 'knex';
import { archiveTeam, changeCaptain } from '../../team-service/repositories/team-operations';

/**
 * UserCascadeService
 * Handles cascade effects when a user is deleted
 * Manages team removal, captain transfer, challenge cancellation, and stats archival
 */
export class UserCascadeService {
  async handleUserDeletionCascade(userId: number, trx?: Knex.Transaction): Promise<void> {
    if (!userId || userId <= 0) throw new Error('Invalid user ID');
    if (!trx) return db.transaction(tx => this.handleUserDeletionCascade(userId, tx));

    // Block new invitations and memberships until the account is inactive.
    await trx('users').where({ id: userId }).forNoKeyUpdate().first('id');
    await this.cancelPendingChallenges(userId, trx);
    await this.archiveUserStats(userId, trx);
    await this.removeFromTeams(userId, trx);
    await trx('team_invitations').where({ user_id: userId, status: 'pending' })
      .update({ status: 'cancelled', updated_at: trx.fn.now() });
    await this.clearUserSports(userId, trx);
    await this.removeFromPickleballLeagues(userId, trx);
    await this.removeFromPaddleTournaments(userId, trx);
  }

  async removeFromTeams(userId: number, trx?: Knex.Transaction): Promise<void> {
    if (!trx) return db.transaction(tx => this.removeFromTeams(userId, tx));
    await this.transferCaptaincy(userId, trx);
    await trx('team_members').where({ user_id: userId }).delete();
  }

  async transferCaptaincy(userId: number, trx?: Knex.Transaction): Promise<void> {
    if (!trx) return db.transaction(tx => this.transferCaptaincy(userId, tx));

    // Lock all memberships in team ID order, including teams where a concurrent
    // transfer could make the departing user captain while we wait.
    const memberships = trx('team_members').where({ user_id: userId }).select('team_id');
    const teams = await trx('teams').whereIn('id', memberships).whereNull('deleted_at')
      .orderBy('id').forUpdate().select('id', 'captain_id');
    for (const team of teams) {
      if (team.captain_id !== userId) continue;
      const successor = await trx('team_members').where({ team_id: team.id })
        .whereIn('user_id', trx('users').where({ status: 'active' }).select('id'))
        .whereNot({ user_id: userId }).orderBy(['joined_at', 'user_id']).first('user_id');
      if (successor) {
        await changeCaptain(trx, team.id, successor.user_id);
      } else {
        await archiveTeam(trx, team.id);
      }
    }
  }

  /**
   * Cancel all pending challenges created by or involving the user
   * @param userId - User ID
   * @param trx - Optional transaction
   */
  async cancelPendingChallenges(userId: number, trx?: Knex.Transaction): Promise<void> {
    const query = trx || db;
    if (!await query.schema.hasTable('challenges')) return;

    try {
      // Cancel challenges where user is challenger
      await query('challenges')
        .update({ status: 'cancelled' })
        .where({ challenger_id: userId, status: 'pending' });

      // Cancel challenges where user is challenged
      await query('challenges')
        .update({ status: 'cancelled' })
        .where({ challenged_id: userId, status: 'pending' });
    } catch (error: any) {
      // If tables don't exist yet (early development), log but don't fail
      if (error.code === '42P01') {
        console.log('Challenge tables not yet created - skipping challenge cancellation');
        return;
      }
      throw error;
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
