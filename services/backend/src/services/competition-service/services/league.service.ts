import { Knex } from 'knex';
import db from '../../../shared/database/connection';
import { check, involving, Team } from '../repositories/competition.repository';
import { schedule } from './schedule.service';
import { standings } from './standings.service';

interface League {
  id: string;
  starts_at: Date;
  sport_name: string;
  organiser_id: number | null;
  status: string;
}

export async function findLeague(id: string, trx?: Knex.Transaction) {
  const query = (trx ?? db)<League>('leagues').where({ id });
  if (trx) query.forUpdate();
  const league = await query.first();
  check(league, 404, 'League not found');
  if (trx) check(league.status !== 'cancelled', 409, 'League cancelled');
  return league;
}

function activeTeams(connection: Knex, league_id: string): Promise<string[]> {
  return connection('league_teams').where({ league_id, withdrawn: false })
    .orderBy(['joined_at', 'id']).pluck('team_id');
}

export async function readSeason(id: string, table: boolean) {
  await findLeague(id);
  const matches = db('challenges').where({ league_id: id });
  if (!table) return matches.orderBy(['proposed_at', 'id']);
  return standings(await activeTeams(db, id), await matches.where({ status: 'completed' }));
}

export async function start(trx: Knex.Transaction, user: number, id: string) {
  const league = await findLeague(id, trx);
  check(user === league.organiser_id, 403, 'Organiser required');
  check(league.status === 'open', 409, 'Already started');
  const teams = await activeTeams(trx, id);
  check(teams.length >= 3, 409, 'At least three teams required');
  await schedule(trx, id, league.starts_at, teams);
  const [started] = await trx('leagues').where({ id }).update({ status: 'started' }).returning('*');
  return started;
}

export async function membership(
  trx: Knex.Transaction, user: number, league_id: string, team_id: string, join: boolean
) {
  const league = await findLeague(league_id, trx);
  const team = await trx<Team>('teams').where({ id: team_id }).first();
  check(team, 404, 'Team not found');
  check(team.captain_id === user, 403, 'Captain required');
  if (!join) return withdraw(trx, league_id, team_id);

  check(league.status === 'open' && league.starts_at.getTime() > Date.now(), 409, 'Registration closed');
  check(team.is_public && team.sport_name === league.sport_name, 400, 'Public team of same sport required');
  const teams = await activeTeams(trx, league_id);
  check(teams.length < 8, 409, 'League full');
  const [entry] = await trx('league_teams').insert({ league_id, team_id })
    .onConflict().ignore().returning('*');
  check(entry, 409, 'Team already registered');
  return entry;
}

export async function withdraw(trx: Knex.Transaction, league_id: string, team_id: string) {
  const [entry] = await trx('league_teams').where({ league_id, team_id, withdrawn: false })
    .update({ withdrawn: true }).returning('*');
  check(entry, 409, 'Team is not participating');
  await involving(trx('challenges'), [team_id]).where({ league_id, status: 'accepted' })
    .update({ status: 'cancelled' });
  return entry;
}
