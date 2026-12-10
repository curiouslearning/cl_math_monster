// Jest transformer for static assets (images, audio, styles): every such
// import resolves to an empty module in tests.
module.exports = {
  process() {
    return { code: 'module.exports = {};' };
  },
};
