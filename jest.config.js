const preset = require('@react-native/jest-preset');

module.exports = {
  preset: '@react-native/jest-preset',
  // The first Android render also transforms native dependencies on cold runs.
  testTimeout: 20000,
  haste: { ...preset.haste, defaultPlatform: 'android' },
};
