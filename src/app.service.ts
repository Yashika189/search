import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RedisService } from './providers/redis/redis.service';

export interface HealthStatus {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessStatus {
  status: 'ok' | 'degraded';
  dependencies: {
    // Redis is a cache-aside accelerator, not a hard dependency (SearchService
    // and the rate-limit guard both fail open on Redis errors) - reported here
    // for visibility, but its outage alone doesn't flip overall status to "degraded".
    database: 'up' | 'down';
    redis: 'up' | 'down';
  };
}

@Injectable()
export class AppService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  getHealth(): HealthStatus {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  async getReadiness(): Promise<ReadinessStatus> {
    let database: 'up' | 'down' = 'down';
    if (this.dataSource.isInitialized) {
      try {
        await this.dataSource.query('SELECT 1');
        database = 'up';
      } catch {
        database = 'down';
      }
    }
    const redis = this.redisService.isHealthy() ? 'up' : 'down';

    return {
      status: database === 'up' ? 'ok' : 'degraded',
      dependencies: { database, redis },
    };
  }
}
