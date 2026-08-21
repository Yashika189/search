import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AppService } from './app.service';

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @ApiOperation({ summary: 'Liveness check' })
  @Get('health')
  health() {
    return this.appService.getHealth();
  }

  @ApiOperation({ summary: 'Readiness check (database + Redis connectivity)' })
  @Get('health/ready')
  async ready(@Res() res: Response) {
    const readiness = await this.appService.getReadiness();
    // Writes the response directly (bypassing ResponseInterceptor/HttpExceptionFilter,
    // which are shaped for the search API's envelope) so this stays a plain
    // status-code-driven probe body, the format load balancers/k8s expect.
    const statusCode =
      readiness.status === 'ok'
        ? HttpStatus.OK
        : HttpStatus.SERVICE_UNAVAILABLE;
    res.status(statusCode).json(readiness);
  }
}
