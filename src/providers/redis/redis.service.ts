import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import RedisClient from '@redis/client/dist/lib/client';
import { createClient } from 'redis';

export type RedisClientType = ReturnType<typeof createClient>;
@Injectable()
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  protected redisClient;
  constructor(private configService: ConfigService) { }

  async connectToRedis() {
    try {
      const redisHost = this.configService.get<string>('REDIS.HOST');
      const redisPort = this.configService.get<number>('REDIS.PORT');

      this.redisClient = createClient({
        socket: {
          host: redisHost,
          port: redisPort,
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
    try {
      if (ttl) {
        return await this.redisClient.set(key, value, {
          EX: ttl, // TTL in seconds
        });
      }
      else {
        return await this.redisClient.set(key, value)
      }
    } catch (error) {
      throw error;
    }
  }

  async get(key: string): Promise<string> {
    try {
      return await this.redisClient.get(key);
    } catch (error) {
      throw error;
    }
  }

  async getAllKeys(pattern: string): Promise<string[]> {
    try {
      // SCAN is non-blocking (unlike KEYS), so it's safe to run against a
      // shared production Redis instance without stalling other clients.
      const keys: string[] = [];
      for await (const key of this.redisClient.scanIterator({
        MATCH: pattern,
        COUNT: 100,
      })) {
        keys.push(key);
      }
      return keys;
    } catch (error) {
      throw error;
    }
  }

  async del(key: string) {
    try {
      return await this.redisClient.del(key);
    } catch (error) {
      throw error;
    }
  }

  async exists(key: string) {
    try {
      return await this.redisClient.exists(key);
    } catch (error) {
      throw error;
    }
  }

  async incr(key: string) {
    try {
      return await this.redisClient.incr(key);
    } catch (error) {
      throw error;
    }
  }

  async expire(key: string, ttl: number): Promise<boolean> {
    try {
      return await this.redisClient.expire(key, ttl);
    } catch (error) {
      throw error;
    }
  }

  async setNX(key: string, value: string, ttl: number): Promise<boolean> {
    try {
      const result = await this.redisClient.set(key, value, { EX: ttl, NX: true });
      return result === 'OK';
    } catch (error) {
      throw error;
    }
  }

  async delByPattern(pattern: string): Promise<number> {
    const DELETE_BATCH_SIZE = 500;
    try {
      const keys = await this.getAllKeys(pattern + "*");
      if (keys.length === 0) {
        return 0;
      }
      let deletedCount = 0;
      for (let i = 0; i < keys.length; i += DELETE_BATCH_SIZE) {
        const batch = keys.slice(i, i + DELETE_BATCH_SIZE);
        // UNLINK reclaims memory asynchronously, keeping this non-blocking
        // for other clients on a shared Redis instance.
        deletedCount += await this.redisClient.unlink(batch);
      }
      return deletedCount;
    } catch (error) {
      throw error;
    }
  }
}
