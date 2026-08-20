import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SearchService } from './search.service';
import { SearchItemDto } from './dtos/search.dto';
import { ResponseMessage } from '../../common/decorators/response-message.decorator';
import { MESSAGES } from '../../common/constants/message.constants';
import { SearchRateLimitGuard } from './guards/search-rate-limit.guard';

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @ApiOperation({ summary: 'Search for items' })
  @ResponseMessage(MESSAGES.SUCCESS.ITEMS_RETRIEVED)
  @UseGuards(SearchRateLimitGuard)
  @Get('search')
  async search(@Query() query: SearchItemDto) {
    return this.searchService.search(query);
  }
}
