import { Knex } from 'knex';
import bcrypt from 'bcrypt';

export async function seed(knex: Knex): Promise<void> {
  // Delete existing data (in reverse order due to foreign keys)
  await knex('user_sports').del();
  await knex('users').del();

  // Hash password for test users
  const hashedPassword = await bcrypt.hash('Password123!', 10);

  // Insert test users
  const users = await knex('users')
    .insert([
      {
        username: 'john_cricket',
        email: 'john@example.com',
        password_hash: hashedPassword,
        full_name: 'John Smith',
        skill_level: 'advanced',
        location_name: 'Mumbai, India',
        status: 'active',
      },
      {
        username: 'sarah_football',
        email: 'sarah@example.com',
        password_hash: hashedPassword,
        full_name: 'Sarah Johnson',
        skill_level: 'advanced',
        location_name: 'Bangalore, India',
        status: 'active',
      },
      {
        username: 'mike_tennis',
        email: 'mike@example.com',
        password_hash: hashedPassword,
        full_name: 'Mike Chen',
        skill_level: 'intermediate',
        location_name: 'Delhi, India',
        status: 'active',
      },
      {
        username: 'priya_badminton',
        email: 'priya@example.com',
        password_hash: hashedPassword,
        full_name: 'Priya Sharma',
        skill_level: 'expert',
        location_name: 'Chennai, India',
        status: 'active',
      },
      {
        username: 'alex_multisport',
        email: 'alex@example.com',
        password_hash: hashedPassword,
        full_name: 'Alex Kumar',
        skill_level: 'intermediate',
        location_name: 'Pune, India',
        status: 'active',
      },
    ])
    .returning(['id', 'username']);

  // Insert user sports preferences
  await knex('user_sports').insert([
    // John - Cricket
    {
      user_id: users.find((u) => u.username === 'john_cricket')?.id,
      sport_name: 'Cricket',
      skill_level: 'advanced',
      years_experience: 8,
      preferred_position: 'Batsman',
    },
    // Sarah - Football
    {
      user_id: users.find((u) => u.username === 'sarah_football')?.id,
      sport_name: 'Football',
      skill_level: 'advanced',
      years_experience: 6,
      preferred_position: 'Midfielder',
    },
    // Mike - Tennis
    {
      user_id: users.find((u) => u.username === 'mike_tennis')?.id,
      sport_name: 'Tennis',
      skill_level: 'intermediate',
      years_experience: 4,
      preferred_position: 'Singles/Doubles',
    },
    // Priya - Badminton
    {
      user_id: users.find((u) => u.username === 'priya_badminton')?.id,
      sport_name: 'Badminton',
      skill_level: 'expert',
      years_experience: 10,
      preferred_position: 'Singles',
    },
    // Alex - Multiple sports
    {
      user_id: users.find((u) => u.username === 'alex_multisport')?.id,
      sport_name: 'Football',
      skill_level: 'intermediate',
      years_experience: 5,
      preferred_position: 'Forward',
    },
    {
      user_id: users.find((u) => u.username === 'alex_multisport')?.id,
      sport_name: 'Cricket',
      skill_level: 'beginner',
      years_experience: 2,
      preferred_position: 'Bowler',
    },
    {
      user_id: users.find((u) => u.username === 'alex_multisport')?.id,
      sport_name: 'Basketball',
      skill_level: 'intermediate',
      years_experience: 3,
      preferred_position: 'Guard',
    },
  ]);

  console.log('✅ Seeded 5 test users with sports preferences');
}
