import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as fs from "fs";
import * as path from "path";
import { SWAGGER_CONFIG } from './swagger.config';

export function createDocument(app: INestApplication) {
  const options = new DocumentBuilder()
    .setTitle(SWAGGER_CONFIG.TITLE)
    .setDescription(SWAGGER_CONFIG.DESCRIPTION)
    .setVersion(SWAGGER_CONFIG.VERSION)
    .addBasicAuth()
    .addBearerAuth();

  for (const tag of SWAGGER_CONFIG.tags) {
    options.addTag(tag.name, tag.description);
  }
  
  const config = options.build();
  const document = SwaggerModule.createDocument(app, config);

  const swaggerPath = path.resolve(process.cwd(), "swagger.json");
  fs.writeFileSync(swaggerPath, JSON.stringify(document, null, 2), {
    encoding: "utf8",
  });

  SwaggerModule.setup(SWAGGER_CONFIG.PATH, app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      deepObject: true,
    },
  });
}
