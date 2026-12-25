import { z } from 'zod';
import { SUPPORTED_SPORTS } from '../../user-service/schemas/user-sports.schema';

export const createTeamSchema = z.object({
  name: z.string().trim().min(1).max(100),
  sport_name: z.enum(SUPPORTED_SPORTS),
  description: z.string().max(500).optional(),
  logo_url: z.string().max(500).url().regex(/^https?:\/\//i).optional(),
  location_city: z.string().trim().min(1).max(100).optional(),
  is_public: z.boolean().default(true),
  max_members: z.number().int().min(2).max(30).default(12),
});

export const updateTeamSchema = createTeamSchema.omit({ sport_name: true })
  .partial().strict().refine(data => Object.keys(data).length > 0, 'No changes supplied');

const userId = z.number().int().positive().max(2147483647);
const digits = z.string().regex(/^\d+$/).transform(Number);
export const idParams = z.object({ id: z.string().uuid() });
export const memberParams = idParams.extend({ userId: digits.pipe(userId) });
export const userBody = z.object({ user_id: userId }).strict();
export const listTeamsSchema = z.object({
  sport_name: createTeamSchema.shape.sport_name.optional(),
  location_city: createTeamSchema.shape.location_city,
  limit: digits.pipe(z.number().int().min(1).max(100)).default('20'),
  offset: digits.pipe(z.number().int().nonnegative().safe()).default('0'),
}).strict();

export type TeamFilters = z.infer<typeof listTeamsSchema>;
export type TeamChanges = z.infer<typeof updateTeamSchema>;
export type CreateTeamData = z.infer<typeof createTeamSchema>;
