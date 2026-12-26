import { Knex } from 'knex';
import db from '../../../shared/database/connection';
import { PaginationService } from '../../user-service/services/pagination.service';
import { check, involving, lockTeams, requireMember, sides } from '../repositories/competition.repository';
import { ChallengeInput, Filters } from '../schemas/competition.schema';

export async function send(trx: Knex.Transaction, userId: number, input: ChallengeInput) {
  const [sender, target] = await lockTeams(trx, sides(input));
  check(sender.captain_id === userId, 403, 'Only the challenger captain can send');
  check(target.is_public && await trx('team_members').where({ team_id: target.id }).first(),
    404, 'Team not found');
  check(target.captain_id !== userId, 409, 'Same captain');
  check(sender.sport_name === target.sport_name, 400, 'Sports must match');
  const [created] = await trx('challenges').insert(input).onConflict().ignore().returning('*');
  check(created, 409, 'Already an open challenge between these teams');
  return created;
}

export async function getChallenge(id: string, userId: number) {
  const game = await db('challenges').where({ id }).first();
  check(game, 404, 'Challenge not found');
  await requireMember(userId, sides(game));
  return game;
}

export async function list(userId: number, { team_id, status, limit, offset }: Filters) {
  await requireMember(userId, [team_id]);
  const query = involving(db('challenges'), [team_id]);
  if (status) query.where({ status });
  const [{ count }] = await query.clone().count('* as count');
  const items = await query.orderBy('created_at', 'desc').orderBy('id', 'desc')
    .limit(limit).offset(offset);
  return new PaginationService().paginateResults(items, Number(count), limit, offset);
}
