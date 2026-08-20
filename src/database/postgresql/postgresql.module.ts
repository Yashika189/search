import { Global, Module, OnModuleInit } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { PostgresConfigService } from "./postgresql-config.service";

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    TypeOrmModule.forRootAsync({
      useClass: PostgresConfigService,
    }),
  ],
  exports: [TypeOrmModule],
})
export class PostgreSQLServiceModule implements OnModuleInit {
  constructor(private dataSource: DataSource) {}

  async onModuleInit() {
    if (this.dataSource.isInitialized) {
      console.log("PostgreSQL connection established successfully.");
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;');
    } else {
      console.error("PostgreSQL connection is not initialized.");
    }
  }
}
