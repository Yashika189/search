export const SWAGGER_CONFIG = {
  PATH: `search/api-docs`,
  TITLE: `Search APIs`,
  DESCRIPTION: `APIs Documentation for Search App.`,
  VERSION: '1.0',
  AUTH_TYPE: 'basic',
  Add_API_KEY: {
    NAME: 'Authorization',
    IN: 'header',
  },
  tags: [
    {
      name: `Search_APIs`,
      description: `APIs for Search.`,
    },
  ],
};
