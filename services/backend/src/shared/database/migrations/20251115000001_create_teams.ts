import { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('teams', (table) => {
    table.uuid('id').primary().defaultTo(knex.fn.uuid());
    table.string('name', 100).notNullable();
    table.string('sport_name', 50).notNullable();
    table.integer('captain_id').references('id').inTable('users').onDelete('SET NULL');
    table.string('description', 500);
    table.string('logo_url', 500);
    table.string('location_city', 100);
    table.boolean('is_public').notNullable().defaultTo(true);
    table.timestamps(true, true);
    table.unique(['sport_name', 'name']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('teams');
}
