import { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('team_members', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.uuid('team_id').notNullable().references('id').inTable('teams').onDelete('CASCADE');
    table.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.enu('role', ['captain', 'member']).notNullable().defaultTo('member');
    table.timestamp('joined_at').notNullable().defaultTo(knex.fn.now());
    table.unique(['team_id', 'user_id']);
    table.unique(['team_id'], { predicate: knex.whereRaw("role = 'captain'") });
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('team_members');
}
