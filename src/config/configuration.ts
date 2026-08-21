export const configuration = async () => {
  return Object.freeze({
    PORT: process.env['USER_PORT'] || 3000,
    APP_NAME: process.env['APP_NAME'] || 'SearchAPI',
    APP_URL: process.env['APP_URL'] || 'http://localhost:3000',
    SERVICE_NAME: 'search',
    SERVICE_URL: process.env['SEARCH_API_URL'] || 'http://localhost:3000',
    POSTGRES: {
      DB_NAME: process.env['POSTGRES_DB_NAME'],
      DB_HOST: process.env['POSTGRES_DB_HOST'],
      DB_PORT: process.env['POSTGRES_DB_PORT'],
      DB_USER: process.env['POSTGRES_DB_USER'],
      DB_PASSWORD: process.env['POSTGRES_DB_PASSWORD'],
      DB_URL: `postgres://${process.env['POSTGRES_DB_USER']}:${process.env['POSTGRES_DB_PASSWORD']}@${process.env['POSTGRES_DB_HOST']}:${process.env['POSTGRES_DB_PORT']}/${process.env['POSTGRES_DB_NAME']}`,
    },
    REDIS: {
      HOST: process.env['REDIS_HOST'] || 'localhost',
      PORT: parseInt(process.env['REDIS_PORT'] || '6379', 10),
    },
  });
};
