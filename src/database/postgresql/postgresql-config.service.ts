import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { TypeOrmModuleOptions, TypeOrmOptionsFactory } from "@nestjs/typeorm";
import * as path from "path";

@Injectable()
export class PostgresConfigService implements TypeOrmOptionsFactory {
  constructor(private configService: ConfigService) {}

  createTypeOrmOptions(): TypeOrmModuleOptions {
    const POSTGRES = this.configService.get("POSTGRES");
    const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = POSTGRES;

    return {
      type: "postgres",
      host: DB_HOST,
      port: DB_PORT,
      username: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
      autoLoadEntities: true,
      synchronize: false,
      logging: true,
      entities: [path.join(__dirname, "..", "models", "*.model.{ts,js}")],
      migrations: [path.join(__dirname, "..", "..", "migrations", "*.{ts,js}")],
      // Off by default — migrations (esp. CREATE INDEX CONCURRENTLY) should be run
      // deliberately via `npm run typeorm migration:run`, not implicitly on every boot.
      migrationsRun: process.env["RUN_MIGRATIONS_ON_BOOT"] === "true",
      // Required so migrations that set `transaction = false` on themselves (e.g. for
      // CREATE INDEX CONCURRENTLY) aren't rejected by the default "all" transaction mode.
      migrationsTransactionMode: "each",
    };
  }
}
