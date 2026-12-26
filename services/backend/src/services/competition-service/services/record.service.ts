import db from '../../../shared/database/connection';
import { check, Pair, requireMember, sides } from '../repositories/competition.repository';
import { Score } from '../schemas/competition.schema';

export type Played = Pair & Score;

export async function record(id: string, userId: number) {
  const team = await db('teams').where({ id }).first();
  check(team, 404, 'Team not found');
  if (!team.is_public) await requireMember(userId, [id]);

  // A void or late confirmation can affect later opponents transitively.
  const games = await db<Played>('challenges').where('status', 'completed')
    .select('challenger_team_id', 'challenged_team_id', 'challenger_score', 'challenged_score')
    .orderBy(['proposed_at', 'id']);
  const ratings = new Map<string, number>();
  let won = 0;
  let lost = 0;
  for (const game of games) {
    const [winner, loser] = game.challenger_score > game.challenged_score
      ? sides(game) : sides(game).reverse();
    const winnerRating = ratings.get(winner) ?? 1000;
    const loserRating = ratings.get(loser) ?? 1000;
    const expected = 1 / (1 + 10 ** ((loserRating - winnerRating) / 400));
    const change = Math.round(32 * (1 - expected));
    ratings.set(winner, winnerRating + change);
    ratings.set(loser, loserRating - change);
    if (winner === id) won++;
    if (loser === id) lost++;
  }
  return { played: won + lost, won, lost, rating: ratings.get(id) ?? 1000 };
}
