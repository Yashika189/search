import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions, TypeOrmOptionsFactory } from '@nestjs/typeorm';
import { buildDatabaseOptions } from '../../config/database.config';

@Injectable()
export class PostgresConfigService implements TypeOrmOptionsFactory {
  constructor(private configService: ConfigService) {}

  createTypeOrmOptions(): TypeOrmModuleOptions {
    const POSTGRES = this.configService.get('POSTGRES');
    const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = POSTGRES;

    return {
      ...buildDatabaseOptions({
        host: DB_HOST,
        port: DB_PORT,
        username: DB_USER,
        password: DB_PASSWORD,
        database: DB_NAME,
      }),
      autoLoadEntities: true,
      synchronize: false,
      logging:
        process.env['NODE_ENV'] === 'production' ? ['error', 'warn'] : true,
      // Off by default — migrations (esp. CREATE INDEX CONCURRENTLY) should be run
      // deliberately via `npm run typeorm migration:run`, not implicitly on every boot.
      migrationsRun: process.env['RUN_MIGRATIONS_ON_BOOT'] === 'true',
    };
  }
}
