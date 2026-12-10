// STANDALONE stub for `@sentry/browser`.
//
// Wired in by `webpack.config.js` via `NormalModuleReplacementPlugin`.
//
// `Sentry.init()` is intentionally NOT called in the FTM bundle today,
// but the import is at the top of `mathMonster.ts` and we want to
// guarantee that:
//   1. The real Sentry SDK does not get bundled into standalone builds.
//   2. If anyone adds `Sentry.init()` later without remembering to gate
//      it, the call here is a no-op rather than firing requests to
//      sentry.io (which the container's CR-NetGuard would block).
//
// Only the surface area the codebase touches is exposed.

/* eslint-disable @typescript-eslint/no-unused-vars */
export function init(_opts?: unknown): void {}
export function captureException(_e?: unknown): void {}
export function captureMessage(_msg?: unknown): void {}
export function setUser(_user?: unknown): void {}
export function setTag(_key?: string, _value?: unknown): void {}
export function setContext(_name?: string, _ctx?: unknown): void {}
export function addBreadcrumb(_b?: unknown): void {}
export function close(): Promise<boolean> {
    return Promise.resolve(true);
}
export function flush(_timeout?: number): Promise<boolean> {
    return Promise.resolve(true);
}
/* eslint-enable @typescript-eslint/no-unused-vars */
