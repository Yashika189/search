import { Module } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchController } from './search.controller';
import { DataBaseModule } from '../../database/database.module';
import { SearchRateLimitGuard } from './guards/search-rate-limit.guard';

@Module({
  imports: [DataBaseModule],
  controllers: [SearchController],
  providers: [SearchService, SearchRateLimitGuard],
})
export class SearchModule {}
