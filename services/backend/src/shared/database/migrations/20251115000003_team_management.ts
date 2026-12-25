import { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('teams', table => {
    table.integer('max_members').notNullable().defaultTo(12);
    table.check('max_members BETWEEN 2 AND 30', [], 'teams_capacity_check');
    table.timestamp('deleted_at');
    table.dropUnique(['sport_name', 'name']);
  });
  await knex.raw('CREATE UNIQUE INDEX active_team_name ON teams (sport_name, name) WHERE deleted_at IS NULL');

  await knex.schema.createTable('team_invitations', table => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.uuid('team_id').notNullable().references('teams.id').onDelete('CASCADE');
    table.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    table.enu('status', ['pending', 'accepted', 'declined', 'cancelled']).notNullable().defaultTo('pending');
    table.timestamps(true, true);
    table.unique(['user_id', 'team_id'], { predicate: knex.whereRaw("status = 'pending'") });
  });
}

export async function down(knex: Knex): Promise<void> {
  // Requests can touch these tables in either order. Fail fast on contention
  // so rollback never waits for a request that needs one of our locks.
  await knex.raw('LOCK TABLE teams, team_invitations IN ACCESS EXCLUSIVE MODE NOWAIT');
  // Dropping deleted_at would expose archived teams and could violate the old unique constraint.
  if (await knex('teams').whereNotNull('deleted_at').first('id')) {
    throw new Error('Resolve archived teams before rolling back team management');
  }
  await knex.schema.dropTable('team_invitations');
  await knex.schema.alterTable('teams', table => {
    table.dropColumns('max_members', 'deleted_at');
    table.unique(['sport_name', 'name']);
  });
}
