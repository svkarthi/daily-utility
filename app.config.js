const appJson = require('./app.json');

module.exports = () => {
  const baseUrl = process.env.EXPO_BASE_URL;
  const plugins = [...(appJson.expo.plugins || [])];

  // Enable Sentry native source-map upload automatically only when Sentry CI secrets are configured.
  if (process.env.SENTRY_ORG && process.env.SENTRY_PROJECT) {
    plugins.push([
      '@sentry/react-native/expo',
      {
        organization: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
      },
    ]);
  }

  return {
    ...appJson.expo,
    plugins,
    experiments: {
      ...(appJson.expo.experiments || {}),
      ...(baseUrl ? { baseUrl } : {}),
    },
  };
};
