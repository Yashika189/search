import { Global, Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PostgresConfigService } from './postgresql-config.service';

// ConfigModule is already registered globally (with the app's `configuration`
// factory) in app.module.ts - registering it again here without that factory
// risks a second, differently-shaped ConfigService being resolved for this
// module's DI subtree. Just consume the existing global instance.
@Global()
@Module({
  imports: [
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
      console.log('PostgreSQL connection established successfully.');
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');
      await this.dataSource.query(
        'CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;',
      );
    } else {
      console.error('PostgreSQL connection is not initialized.');
    }
  }
}
