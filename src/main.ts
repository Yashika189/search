import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import * as compression from 'compression';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createDocument, SWAGGER_CONFIG } from './swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Lets RedisModule's OnApplicationShutdown hook (clean Redis disconnect)
  // actually run on SIGTERM/SIGINT - Nest does not wire these up by default.
  app.enableShutdownHooks();

  // Only trust X-Forwarded-For when explicitly told how many reverse-proxy
  // hops sit in front of this service (e.g. "1" behind a single ALB/nginx).
  // Left unset, Express ignores the header entirely, which keeps the search
  // rate-limit guard's `request.ip` key safe from spoofing by default.
  const trustProxy = process.env['TRUST_PROXY_HOPS'];
  if (trustProxy) {
    app.getHttpAdapter().getInstance().set('trust proxy', Number(trustProxy));
  } else if (process.env['NODE_ENV'] !== 'local') {
    // If this service actually sits behind a reverse proxy/LB (the common case
    // outside local dev) and TRUST_PROXY_HOPS isn't set, request.ip resolves to
    // the proxy's IP for every client - the search rate-limit guard then keys
    // its whole 30 req/60s budget off that one IP, throttling all traffic.
    console.warn(
      'TRUST_PROXY_HOPS is not set - if this service is behind a reverse proxy/load balancer, ' +
        'the search rate limiter will key off the proxy IP for every client. Set TRUST_PROXY_HOPS ' +
        'to the number of proxy hops in front of this service.',
    );
  }

  // Express default leaks the framework in every response; no reason to advertise it.
  app.getHttpAdapter().getInstance().disable('x-powered-by');

  app.use(compression());

  // Global configurations
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      stopAtFirstError: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.enableCors({
    origin: '*',
    methods: 'GET',
  });

  app.useGlobalFilters(new HttpExceptionFilter());

  // Listen on configured port
  const configService = app.get(ConfigService);
  const port = configService.get('PORT') || 3000;
  const serviceName = configService.get('SERVICE_NAME') || 'search';

  app.setGlobalPrefix(`/${serviceName.toLowerCase()}/api/v1`);

  createDocument(app);

  await app.listen(port, '0.0.0.0');

  console.log(`SERVER RUNNING ON PORT ${port}`);
  console.log(
    `Swagger Docs available at http://localhost:${port}/${SWAGGER_CONFIG.PATH}`,
  );
}
void bootstrap();
