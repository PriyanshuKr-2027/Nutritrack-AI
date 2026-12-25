const { withProjectBuildGradle } = require('expo/config-plugins');

module.exports = config => withProjectBuildGradle(config, result => {
  const gradle = result.modResults;
  if (!gradle.contents.includes('ext.ocrUseBundled = true')) {
    gradle.contents += '\next.ocrUseBundled = true\next.ocrModels = ["latin"]\n';
  }
  return result;
});
