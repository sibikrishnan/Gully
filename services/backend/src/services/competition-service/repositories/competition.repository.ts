import { Knex } from 'knex';
import db from '../../../shared/database/connection';
import { AppError } from '../../../shared/middleware/error.middleware';

export interface Team {
  id: string;
  captain_id: number | null;
  sport_name: string;
  is_public: boolean;
}

export interface Pair {
  challenger_team_id: string;
  challenged_team_id: string;
}

export function sides(game: Pair) {
  return [game.challenger_team_id, game.challenged_team_id];
}

export function check(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new AppError(message, status);
}

// Deletion changes captains across multiple leagues and matches at once. Exclude
// it during writes, while unrelated competition transactions can run concurrently.
export async function competitionWrite<T>(
  userId: number, write: (trx: Knex.Transaction) => Promise<T>
) {
  return db.transaction(async trx => {
    await trx.raw('LOCK TABLE teams IN ROW EXCLUSIVE MODE');
    check(await trx('users').where({ id: userId, status: 'active' }).first(), 403, 'Inactive account');
    return write(trx);
  });
}

export async function lockTeams(trx: Knex.Transaction, ids: string[]) {
  // Always acquire both sides in the same order before checking the schedule.
  const teams = await trx<Team>('teams').whereIn('id', ids).orderBy('id').forUpdate();
  return ids.map(id => {
    const team = teams.find(row => row.id === id);
    check(team, 404, 'Team not found');
    return team;
  });
}

export function involving(query: Knex.QueryBuilder, ids: string[]) {
  return query.where(q => q.whereIn('challenger_team_id', ids).orWhereIn('challenged_team_id', ids));
}

export async function checkSlot(trx: Knex.Transaction, game: Pair, time: Date, except?: string) {
  const gap = 2 * 3600000;
  const clashes = involving(trx('challenges'), sides(game))
    .whereIn('status', ['accepted', 'completed', 'voided'])
    .where('proposed_at', '>', new Date(time.getTime() - gap))
    .where('proposed_at', '<', new Date(time.getTime() + gap));
  if (except) clashes.whereNot({ id: except });
  check(!await clashes.first(), 409, 'Team already scheduled within two hours');
}

export async function requireMember(userId: number, ids: string[]) {
  const member = await db('team_members').where({ user_id: userId }).whereIn('team_id', ids).first();
  check(member, 404, 'Not found');
}
