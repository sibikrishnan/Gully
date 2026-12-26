import { Knex } from 'knex';
import { check, checkSlot, lockTeams, Pair, sides, Team } from '../repositories/competition.repository';
import { Score } from '../schemas/competition.schema';

interface Game extends Pair {
  id: string;
  proposed_at: Date;
  league_id: string | null;
  status: string;
  result_status: string | null;
  submitted_by: number | null;
  submitted_by_team_id: string | null;
  void_requested_by: number | null;
  void_requested_by_team_id: string | null;
  reschedule_requested_by: number | null;
  reschedule_requested_by_team_id: string | null;
  reschedule_at: Date | null;
}

export type Action =
  | { type: 'accept' | 'decline' | 'cancel' | 'result/confirm' | 'result/dispute'
    | 'void-request' | 'void-approve' | 'reschedule/accept' }
  | { type: 'result'; score: Score }
  | { type: 'reschedule'; proposed_at: Date };

export async function act(trx: Knex.Transaction, user: number, id: string, action: Action) {
  const game = await trx<Game>('challenges').where({ id }).forUpdate().first();
  check(game, 404, 'Challenge not found');
  const teams = await lockTeams(trx, sides(game));
  const captain = teams.find(team => team.captain_id === user);
  check(captain, 403, 'Captain required');
  const changes = await transition(trx, game, action, user, captain.id, teams);
  const [updated] = await trx('challenges').where({ id }).update(changes).returning('*');
  return updated;
}

async function transition(
  trx: Knex.Transaction, game: Game, action: Action, user: number, side: string, teams: Team[]
) {
  function otherCaptain(requester: number | null, requestingTeam: string | null) {
    check(user !== requester && teams.some(t => t.id !== requestingTeam && t.captain_id === user),
      403, 'The other captain must respond');
  }
  const pending = game.status === 'pending';
  const accepted = game.status === 'accepted';
  const movable = accepted && game.league_id && !game.result_status;
  switch (action.type) {
    case 'accept':
    case 'decline':
      check(teams[1].captain_id === user, 403, 'Challenged captain required');
      check(pending, 409, 'Challenge is not pending');
      if (action.type === 'decline') return { status: 'declined' };
      check(game.proposed_at.getTime() > Date.now(), 409, 'Match time has passed');
      await checkSlot(trx, game, game.proposed_at);
      return { status: 'accepted' };
    case 'cancel':
      if (pending) check(teams[0].captain_id === user, 403, 'Challenger captain required');
      check(!game.league_id && (pending || (accepted && !game.result_status)), 409, 'Cannot cancel');
      return { status: 'cancelled' };
    case 'result':
      check(accepted && (!game.result_status || game.result_status === 'disputed')
        && game.proposed_at.getTime() < Date.now(), 409, 'Cannot submit a score');
      return {
        ...action.score, result_status: 'submitted', submitted_by: user, submitted_by_team_id: side,
        reschedule_at: null, reschedule_requested_by: null, reschedule_requested_by_team_id: null,
      };
    case 'result/confirm':
    case 'result/dispute':
      otherCaptain(game.submitted_by, game.submitted_by_team_id);
      check(accepted && game.result_status === 'submitted', 409, 'No submitted score');
      return action.type === 'result/confirm'
        ? { status: 'completed', result_status: 'confirmed' } : { result_status: 'disputed' };
    case 'void-request':
      check(game.status === 'completed' && !game.void_requested_by_team_id, 409, 'Cannot request void');
      return { void_requested_by: user, void_requested_by_team_id: side };
    case 'void-approve':
      otherCaptain(game.void_requested_by, game.void_requested_by_team_id);
      check(game.status === 'completed' && game.void_requested_by_team_id, 409, 'No pending void');
      return { status: 'voided', result_status: 'voided' };
    case 'reschedule':
      check(movable, 409, 'Cannot move this match');
      await checkSlot(trx, game, action.proposed_at, game.id);
      return {
        reschedule_at: action.proposed_at, reschedule_requested_by: user,
        reschedule_requested_by_team_id: side,
      };
    case 'reschedule/accept':
      otherCaptain(game.reschedule_requested_by, game.reschedule_requested_by_team_id);
      check(movable && game.reschedule_at && game.reschedule_at.getTime() > Date.now(),
        409, 'No valid move pending');
      await checkSlot(trx, game, game.reschedule_at, game.id);
      return {
        proposed_at: game.reschedule_at, reschedule_at: null,
        reschedule_requested_by: null, reschedule_requested_by_team_id: null,
      };
  }
}
