import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from 'redis';

export type RedisClientType = ReturnType<typeof createClient>;
@Injectable()
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  protected redisClient: RedisClientType;
  constructor(private configService: ConfigService) {}

  async connectToRedis() {
    try {
      const redisHost = this.configService.get<string>('REDIS.HOST');
      const redisPort = this.configService.get<number>('REDIS.PORT');

      this.redisClient = createClient({
        socket: {
          host: redisHost,
          port: redisPort,
          connectTimeout: 10_000,
        },
      });

      await this.redisClient.connect();

      this.redisClient.on('ready', () => {
        this.logger.debug('Redis client connected to server.');
      });

      this.redisClient.on('connect', () => {
        this.logger.debug('Redis client connected.');
      });

      this.redisClient.on('error', (err) => {
        this.logger.error(`Redis error: ${err}`);
      });
      this.logger.debug('Connection to redis successfully!');
    } catch (error) {
      this.logger.error('Redis ERROR.', error);
    }
  }

  async disconnect(): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.quit();
      this.logger.warn('Redis client disconnected.');
    }
  }

  async set(key: string, value: string, ttl?: number): Promise<string> {
    if (ttl) {
      return this.redisClient.set(key, value, {
        EX: ttl, // TTL in seconds
      });
    }
    return this.redisClient.set(key, value);
  }

  async get(key: string): Promise<string> {
    return this.redisClient.get(key);
  }

  async incr(key: string) {
    return this.redisClient.incr(key);
  }

  async setNX(key: string, value: string, ttl: number): Promise<boolean> {
    const result = await this.redisClient.set(key, value, {
      EX: ttl,
      NX: true,
    });
    return result === 'OK';
  }

  isHealthy(): boolean {
    return this.redisClient?.isReady ?? false;
  }
}
