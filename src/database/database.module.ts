import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Item } from './models/items.model';
import { PostgreSQLServiceModule } from './postgresql/postgresql.module';
import { SearchRepository } from './repositories/search.repository';

@Module({
  imports: [
    PostgreSQLServiceModule,
    TypeOrmModule.forFeature([Item]),
  ],
  providers: [
    SearchRepository,
  ],
  exports: [
    PostgreSQLServiceModule,
    SearchRepository,
  ],
})
export class DataBaseModule { }
