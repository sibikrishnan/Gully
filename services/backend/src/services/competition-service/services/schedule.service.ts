import { Knex } from 'knex';
import { checkSlot, lockTeams, Pair } from '../repositories/competition.repository';

interface Fixture extends Pair {
  round: number;
  league_id: string;
  proposed_at: Date;
  status: 'accepted';
}

export async function schedule(trx: Knex.Transaction, leagueId: string, start: Date, teams: string[]) {
  await lockTeams(trx, teams);
  // Rotate all but the first team. An empty seat gives its opponent a bye.
  const seats: (string | null)[] = [...teams];
  if (seats.length % 2) seats.push(null);
  const fixtures: Fixture[] = [];
  for (let round = 1; round < seats.length; round++) {
    const time = new Date(start.getTime() + (round - 1) * 7 * 86400000);
    for (let i = 0; i < seats.length / 2; i++) {
      const a = seats[i];
      const b = seats[seats.length - 1 - i];
      if (!a || !b) continue;
      const pair = { challenger_team_id: a, challenged_team_id: b };
      await checkSlot(trx, pair, time);
      fixtures.push({ ...pair, league_id: leagueId, proposed_at: time, round, status: 'accepted' });
    }
    seats.splice(1, 0, seats.pop()!);
  }
  await trx('challenges').insert(fixtures);
}
