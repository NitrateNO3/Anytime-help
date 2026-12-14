module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Same as the main app: needed for the glass tab bar's animations
    plugins: ['react-native-reanimated/plugin'],
  };
};
