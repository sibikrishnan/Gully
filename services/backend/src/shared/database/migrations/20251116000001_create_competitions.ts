import { Knex } from 'knex';

export async function up(db: Knex): Promise<void> {
  await db.schema.createTable('leagues', table => {
    table.uuid('id').primary().defaultTo(db.fn.uuid());
    table.string('name', 100).notNullable();
    table.string('sport_name', 50).notNullable();
    table.timestamp('starts_at').notNullable();
    table.integer('organiser_id').references('users.id').onDelete('SET NULL');
    table.enu('status', ['open', 'started', 'cancelled']).notNullable().defaultTo('open');
  });
  await db.schema.createTable('league_teams', table => {
    table.increments('id');
    table.uuid('league_id').notNullable().references('leagues.id');
    table.uuid('team_id').notNullable().references('teams.id');
    table.timestamp('joined_at').notNullable().defaultTo(db.fn.now());
    table.boolean('withdrawn').notNullable().defaultTo(false);
    table.unique(['league_id', 'team_id']);
  });
  await db.schema.createTable('challenges', table => {
    table.uuid('id').primary().defaultTo(db.fn.uuid());
    table.uuid('challenger_team_id').notNullable().references('teams.id');
    table.uuid('challenged_team_id').notNullable().references('teams.id');
    table.check('challenger_team_id <> challenged_team_id');
    table.uuid('league_id').references('leagues.id').index();
    table.integer('round');
    table.timestamp('proposed_at').notNullable();
    table.timestamp('created_at').notNullable().defaultTo(db.fn.now());
    table.text('venue_name');
    table.text('message');
    table.enu('status', ['pending', 'accepted', 'declined', 'cancelled', 'completed', 'voided'])
      .notNullable().defaultTo('pending');
    table.integer('challenger_score');
    table.integer('challenged_score');
    table.enu('result_status', ['submitted', 'disputed', 'confirmed', 'voided']);
    table.timestamp('reschedule_at');
    for (const action of ['submitted', 'void_requested', 'reschedule_requested']) {
      table.uuid(action + '_by_team_id').references('teams.id');
      table.integer(action + '_by').references('users.id').onDelete('SET NULL');
    }
    table.index(['challenger_team_id', 'proposed_at']);
    table.index(['challenged_team_id', 'proposed_at']);
  });
  await db.raw(`
    CREATE UNIQUE INDEX open_direct_challenge ON challenges (
      least(challenger_team_id, challenged_team_id),
      greatest(challenger_team_id, challenged_team_id)
    ) WHERE league_id IS NULL AND status IN ('pending', 'accepted')
  `);
}

export async function down(db: Knex): Promise<void> {
  await db.schema.dropTable('challenges').dropTable('league_teams').dropTable('leagues');
}
