// What a run prints, and the error that stops it with a message for the person running it.

// Stops the run: the message is printed as it is, without a stack.
export class RunError extends Error {}

export const say = (title: string) => console.log(`\n\x1b[1m${title}\x1b[0m`);
export const fail = (message: string) => console.error(`\n\x1b[31m✗ ${message}\x1b[0m`);

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
