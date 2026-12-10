const path = require('path');
const webpack = require('webpack');
const nodeEnv = process.env.NODE_ENV || 'development';
const isDev = (nodeEnv !== 'production');
const isStandalone = process.env.STANDALONE === 'true';
const CopyPlugin = require("copy-webpack-plugin");
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const TerserPlugin = require('terser-webpack-plugin');
// const ESLintPlugin = require('eslint-webpack-plugin');

// const eslintConfig = require('./.eslintrc.json');

// const CompressionPlugin = require('compression-webpack-plugin');

const mode = isDev ? 'development' : 'production';
const outputDir = isStandalone ? './build-standalone' : './build';
// In standalone (offline file://) builds we ship a stripped index.html
// without the Facebook Pixel snippet and without the Workbox CDN script,
// since both fire non-file:// network requests that the React Native
// container's CR-NetGuard would block.
const indexHtml = isStandalone
  ? './public/index.standalone.html'
  : './public/index.html';

var config = {
  mode,
  entry: './src/mathMonster.ts',
  devServer: {
    static: {
      directory: path.join(__dirname, 'build'),
    },
    client: {
      overlay: true,
    },
    compress: false,
    port: 8080
  },
  experiments: {
    asyncWebAssembly: true 
  },
  module: {
    rules: [
      {
        test: /\.css$/,
        use: [MiniCssExtractPlugin.loader, 'css-loader'],
      },
      {
        test: /\.s[ac]ss$/,
        use: ["style-loader", "css-loader", "sass-loader"],
      },
      {
        test: /\.tsx?$/,
        use: 'ts-loader',
        // Scope ts-loader to the game's own `src/` so a developer who nests an
        // unrelated repo inside `the project root` (e.g. another
        // pnpm/Vite project under a sibling directory) cannot drag its
        // .ts/.tsx files into this build via tsconfig's default
        // wildcard include. tsconfig.json also pins `include` to
        // `src/**/*` for the same reason — both belts because
        // ts-loader's program creation honours tsconfig but
        // module-resolution requests still fall back to the loader rule.
        include: path.resolve(__dirname, 'src'),
        exclude: /node_modules/,
      },
      {
        test: /\.wasm$/,
        type: 'webassembly/async'
      }
    ],
  },
  output: {
    path: path.resolve(__dirname, outputDir),
    filename: 'mathMonster.js',
    publicPath: './',
    // Wipe the output directory before each build so stale chunks from
    // prior builds (e.g. an older STANDALONE build that still bundled
    // `firebase/analytics`) cannot persist in `build-standalone/` and
    // trip the verification grep. Without this, webpack writes new
    // chunks but leaves leftover files in place.
    clean: true,
  },
  resolve: {
    alias: {
      '@components': path.resolve(__dirname, 'src/components/'),
      '@buttons': path.resolve(__dirname, 'src/components/buttons/'),
      '@popups': path.resolve(__dirname, 'src/components/popups/'),
      '@common': path.resolve(__dirname, 'src/common/'),
      '@constants': path.resolve(__dirname, 'src/constants/'),
      '@data': path.resolve(__dirname, 'src/data/'),
      '@interfaces': path.resolve(__dirname, 'src/interfaces/'),
      '@sceneHandler': path.resolve(__dirname, 'src/sceneHandler/'),
      '@scenes': path.resolve(__dirname, 'src/scenes/'),
      '@events': path.resolve(__dirname, 'src/events/'),
      '@feedbackText': path.resolve(__dirname, 'src/components/feedback-text/'),
      '@gamepuzzles': path.resolve(__dirname, 'src/gamepuzzles/'),
      '@services': path.resolve(__dirname, 'src/services/'),
      '@gameStateService': path.resolve(__dirname, 'src/gameStateService/'),
      '@gameSettingsService': path.resolve(__dirname, 'src/gameSettingsService/'),
      '@tutorials': path.resolve(__dirname, 'src/tutorials/'),
      '@miniGameStateService': path.resolve(__dirname, 'src/miniGame/miniGameStateService'),
      '@miniGames': path.resolve(__dirname, 'src/miniGame/miniGames'),
    },
    extensions: ['.tsx', '.ts', '.js', '.json', '.css', '.sh', '.babelrc', '.eslintignore', '.gitignore', '.d'],
  },
  plugins: [
    // new CompressionPlugin({
    //   test: /\.(js|css|html|svg|mp3|ttf|jpe?g|png)$/, // File types to compress
    //   threshold: 8192, // Minimum size (in bytes) for a file to be compressed
    //   minRatio: 0.8, // Minimum compression ratio
    // }),
    new CopyPlugin({
      patterns: [
        // In STANDALONE we copy the stripped template but emit it as
        // index.html so file:// loaders find it at the expected path.
        { from: indexHtml, to: "./index.html" },
        { from: "./public/index.css", to: "./" },
        { from: "./public/assets", to: "./assets" },
        { from: "./lang", to: "./lang" },
        // Copy BOTH Rive WASM variants from the installed package so
        // they stay in lock-step with `@rive-app/canvas`'s version. The
        // standalone container blocks network access, so the runtime
        // cannot fetch either one from a CDN. On file:// the engine
        // forces `rive_fallback.wasm` (see `CACHED_RIVE_WASM` in
        // `src/constants/index.ts`); on HTTP(S) the optimised
        // `rive.wasm` is used. Both files are copied in both build
        // targets — keeping them in CDN builds is harmless and lets the
        // PWA path also recover gracefully if the optimised WASM fails
        // to instantiate. `force: true` lets these overwrite any older
        // copies under `./public/assets/rive/`.
        {
          from: "node_modules/@rive-app/canvas/rive.wasm",
          to: "assets/rive/rive.wasm",
          force: true,
        },
        {
          from: "node_modules/@rive-app/canvas/rive_fallback.wasm",
          to: "assets/rive/rive_fallback.wasm",
          force: true,
        },
      ],
    }),
    new webpack.DefinePlugin({
      // Drives the build-time branching in mathMonster.ts and
      // base-analytics-integration.ts. Webpack's DefinePlugin replaces
      // each occurrence with a string literal, allowing Terser to
      // tree-shake the unused branch entirely.
      'process.env.STANDALONE': JSON.stringify(isStandalone ? 'true' : 'false'),
    }),

    // STANDALONE: redirect three heavy SDK imports to local stub modules
    // so:
    //   1. the bundle does not contain Statsig (`@curiouslearning/features`),
    //      `@curiouslearning/analytics` (which itself wraps Statsig +
    //      Firebase webConfig), or Sentry;
    //   2. resolution does not fail on ESM-only `exports` fields (e.g.
    //      `@curiouslearning/analytics` does not expose a `require`
    //      condition, so any `require()` call against it from webpack
    //      throws "is not exported under the conditions [require, ...]");
    //   3. any runtime call to those SDKs becomes a no-op that returns
    //      `false` for feature gates and resolves immediately for init.
    //
    // This is wired only when isStandalone is true; the CDN target keeps
    // the real packages.
    ...(isStandalone ? [
      new webpack.NormalModuleReplacementPlugin(
        /^@curiouslearning\/analytics$/,
        path.resolve(__dirname, 'src/standalone-stubs/curiouslearning-analytics.ts')
      ),
      new webpack.NormalModuleReplacementPlugin(
        /^@curiouslearning\/features$/,
        path.resolve(__dirname, 'src/standalone-stubs/curiouslearning-features.ts')
      ),
      new webpack.NormalModuleReplacementPlugin(
        /^@sentry\/browser$/,
        path.resolve(__dirname, 'src/standalone-stubs/sentry-browser.ts')
      ),
    ] : []),

    // TODO: fix lint issues first
    // lint can be tested by running `npm run lint`
    // new ESLintPlugin({
    //   ...eslintConfig,

    //   // TODO: set this to isDev once we fix all the lint errors.
    //   failOnError: false
    // })
  ],
  optimization: {
    minimize: true,
    minimizer: [new TerserPlugin()],
  },
};

if (isDev) {
  config.devtool = 'inline-source-map';
}

module.exports = config