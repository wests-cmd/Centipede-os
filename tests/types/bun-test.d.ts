/**
 * Type-only surface for Bun's built-in test runner used by \`bun test\`.
 * Bun supplies the runtime module; this declaration adds no runtime package.
 */
declare module 'bun:test' {
  export type TestCallback = () => void | Promise<void>;
  export function describe(name: string, callback: TestCallback): void;
  export function it(name: string, callback: TestCallback): void;
  export function test(name: string, callback: TestCallback): void;
  export function beforeEach(callback: TestCallback): void;
  export function afterEach(callback: TestCallback): void;
  export function expect(actual: unknown): any;
}
