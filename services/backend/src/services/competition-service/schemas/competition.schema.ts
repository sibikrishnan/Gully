import { z } from 'zod';
import { SUPPORTED_SPORTS } from '../../user-service/schemas/user-sports.schema';

const uuid = z.string().uuid().toLowerCase();
const future = z.string().datetime({ offset: true }).transform(value => new Date(value))
  .refine(date => date.getTime() > Date.now(), 'Time must be in the future');

export const params = z.object({ id: uuid });
export const entry = z.object({ team_id: uuid });
export const reschedule = z.object({ proposed_at: future });
export const challenge = reschedule.extend({
  challenger_team_id: uuid,
  challenged_team_id: uuid,
  venue_name: z.string().optional(),
  message: z.string().optional(),
}).refine(body => body.challenger_team_id !== body.challenged_team_id, 'Teams must differ');

const score = z.number().int().min(0).max(99);
export const result = z.object({ challenger_score: score, challenged_score: score })
  .refine(body => body.challenger_score !== body.challenged_score, 'Scores must differ');

export const league = z.object({
  name: z.string().trim().min(1).max(100),
  sport_name: z.enum(SUPPORTED_SPORTS),
  starts_at: future,
});

const integer = z.string().regex(/^\d+$/).transform(Number);
export const filters = entry.extend({
  status: z.enum(['pending', 'accepted', 'declined', 'cancelled', 'completed', 'voided']).optional(),
  limit: integer.default('20').pipe(z.number().min(1).max(100)),
  offset: integer.default('0').pipe(z.number().safe()),
});

export type ChallengeInput = z.infer<typeof challenge>;
export type Filters = z.infer<typeof filters>;
export type Score = z.infer<typeof result>;
