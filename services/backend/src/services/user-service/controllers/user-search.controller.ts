/**
 * User Search Controller
 * Handles user search endpoint with filtering, ranking, and pagination
 */

import { Request, Response } from 'express';
import { UserSearchService } from '../services/user-search.service';
import { SearchParams } from '../schemas/user-search.schema';
import { SearchFilters } from '../repositories/user-search.repository';
import { buildLinkHeader } from '../services/pagination.service';

const searchService = new UserSearchService();

/**
 * Handles GET /api/users/search: performs filtered, ranked user search and returns paginated results.
 *
 * Assumes validated query parameters are available on `req.query` and supports filters `query`, `location_city`, `sport`, and `skill_level`, plus pagination via `limit` and `offset`.
 *
 * Responds with 200 and a JSON object containing `data` and `pagination`; sets `X-Total-Count` and `Link` headers when applicable. Responds with 400 for validation failures and 500 for other server errors.
 */
export async function searchUsers(
  req: Request,
  res: Response
): Promise<void> {
  try {
    // Extract validated query parameters
    // Note: validation middleware has already validated and attached to req.query
    // Using type assertion here because Express Request typing doesn't know about our validation
    const validatedParams = req.query as unknown as SearchParams;

    // Build filters object
    const filters: SearchFilters = {
      query: validatedParams.query,
      location_city: validatedParams.location_city,
      sport: validatedParams.sport,
      skill_level: validatedParams.skill_level
    };

    // Build pagination object with defaults
    const pagination = {
      limit: validatedParams.limit ?? 20,
      offset: validatedParams.offset ?? 0
    };

    // Execute search via service
    const result = await searchService.search(filters, pagination);

    // Set pagination headers
    res.setHeader('X-Total-Count', result.pagination.total.toString());

    // Build Link header for pagination
    const baseUrl = `${req.protocol}://${req.get('host')}${req.path}`;
    const linkHeader = buildLinkHeader(
      baseUrl,
      validatedParams,
      result.pagination.hasMore,
      result.pagination.offset,
      result.pagination.limit
    );

    if (linkHeader) {
      res.setHeader('Link', linkHeader);
    }

    // Return formatted response
    res.status(200).json(result);
  } catch (error: any) {
    // Handle validation errors
    if (error.name === 'ZodError') {
      res.status(400).json({
        error: 'Validation failed',
        details: error.errors
      });
      return;
    }

    // Log and return server error
    console.error('Error in searchUsers:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
}