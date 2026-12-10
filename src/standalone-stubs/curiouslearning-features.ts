// STANDALONE stub for `@curiouslearning/features`.
//
// Wired in by `webpack.config.js` via `NormalModuleReplacementPlugin`.
// The real package wraps Statsig's web client and contacts:
//   - https://featureassets.org/v1/initialize
//   - https://prodregistryv2.org/v1/rgstr
//   - https://statsigapi.net/...
//
// In the offline / file:// container build we don't want any of those
// requests, and we don't want the SDK in the bundle. This stub satisfies
// the methods the codebase calls (`initialize()`, `isFeatureEnabled()`,
// `get()`) and returns `false` for every gate, so feature-flagged code
// paths take the default branch.

export class FeatureFlagsService {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    constructor(_opts?: unknown) {}
    async initialize(): Promise<void> {
        return;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    isFeatureEnabled(_flag: string): boolean {
        return false;
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    get(_flag: string): boolean {
        return false;
    }
}
