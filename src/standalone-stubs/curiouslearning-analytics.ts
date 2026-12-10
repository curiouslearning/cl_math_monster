// STANDALONE stub for `@curiouslearning/analytics`.
//
// Wired in by `webpack.config.js` via `NormalModuleReplacementPlugin` so
// every `import ... from '@curiouslearning/analytics'` in the codebase
// resolves to this file in the standalone build. The real package is
// never bundled, never resolved, and never executed in standalone mode.
//
// The shapes mirror the parts of the real package that our code actually
// touches (see `base-analytics-integration.ts`):
//   - AnalyticsService: register(name, strategy), track(name, payload)
//   - FirebaseStrategy: initialize(), firebaseApp
//   - StatsigStrategy: initialize()
//
// In standalone mode `BaseAnalyticsIntegration.initialize()` becomes a
// pure no-op (no Firebase Analytics either — see that file for why),
// so these stubs only exist to satisfy the type contract at compile
// time and to prevent webpack from resolving the real (ESM-only,
// Statsig-laden) package at bundle time.

export class AnalyticsService {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    register(_name: string, _strategy: unknown): void {}
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    track(_eventName: string, _payload: Record<string, unknown>): void {}
}

export class FirebaseStrategy {
    public firebaseApp: unknown = null;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    constructor(_opts?: unknown) {}
    async initialize(): Promise<void> {
        return;
    }
}

export class StatsigStrategy {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    constructor(_opts?: unknown) {}
    async initialize(): Promise<void> {
        return;
    }
}
