import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { createDocument, SWAGGER_CONFIG } from './swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global configurations
  app.useGlobalPipes(
    new ValidationPipe({ transform: true, stopAtFirstError: true }),
  );

  app.enableCors({
    origin: '*',
    methods: 'GET,PUT,POST,DELETE,UPDATE,PATCH',
  });

  // Listen on configured port
  const configService = app.get(ConfigService);
  const port = configService.get('PORT') || 3000;
  const serviceName = configService.get('SERVICE_NAME') || 'search';

  app.setGlobalPrefix(`/${serviceName.toLowerCase()}/api/v1`);

  createDocument(app);

  await app.listen(port, '0.0.0.0');

  console.log(`SERVER RUNNING ON PORT ${port}`);
  console.log(`Swagger Docs available at http://localhost:${port}/${SWAGGER_CONFIG.PATH}`);
}
bootstrap();
