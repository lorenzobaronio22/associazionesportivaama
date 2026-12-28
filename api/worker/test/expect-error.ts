import { expect } from "vite-plus/test";
import { DomainError } from "../domain/errors";

/**
 * Runs one domain rule and asserts its refusal. The Italian message is the
 * contract, and DomainError is the family the routes map.
 */
export function expectError(run: () => unknown, message: string): void {
  let thrown: unknown;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(DomainError);
  expect((thrown as Error).message).toBe(message);
}
