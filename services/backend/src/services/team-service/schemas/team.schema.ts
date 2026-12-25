import { z } from 'zod';
import { SUPPORTED_SPORTS } from '../../user-service/schemas/user-sports.schema';

export const createTeamSchema = z.object({
  name: z.string().trim().min(1).max(100),
  sport_name: z.enum(SUPPORTED_SPORTS),
  description: z.string().max(500).optional(),
  logo_url: z.string().max(500).url().regex(/^https?:\/\//i).optional(),
  location_city: z.string().trim().min(1).max(100).optional(),
  is_public: z.boolean().default(true),
});

export type CreateTeamData = z.infer<typeof createTeamSchema>;
