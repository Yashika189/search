import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Request } from 'express';
import { RedisService } from '../../../providers/redis/redis.service';
import {
  SEARCH_RATE_LIMIT_KEY_PREFIX,
  SEARCH_RATE_LIMIT_MAX_REQUESTS,
  SEARCH_RATE_LIMIT_WINDOW_SECONDS,
} from '../constants/search.constants';

@Injectable()
export class SearchRateLimitGuard implements CanActivate {
  private readonly logger = new Logger(SearchRateLimitGuard.name);

  constructor(private readonly redisService: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const key = `${SEARCH_RATE_LIMIT_KEY_PREFIX}:${request.ip}`;

    try {
      // SET NX EX is atomic: exactly one caller creates the window (with its
      // TTL) in a single round-trip, so a crash or failed follow-up call can
      // never leave the counter without a TTL. Everyone else falls through
      // to INCR, which never touches the TTL already set by the winner.
      const created = await this.redisService.setNX(
        key,
        '1',
        SEARCH_RATE_LIMIT_WINDOW_SECONDS,
      );
      const count = created ? 1 : await this.redisService.incr(key);

      if (count > SEARCH_RATE_LIMIT_MAX_REQUESTS) {
        throw new HttpException(
          'Too many search requests, please try again later',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      // Redis is an accelerator, not a hard dependency: if it's unreachable,
      // fail open rather than taking the search endpoint down.
      this.logger.warn(
        `Rate limit check failed for key "${key}", allowing request through`,
        error,
      );
    }

    return true;
  }
}
