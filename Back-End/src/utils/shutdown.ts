/**
 * Long-lived resources (the pg pool, Redis clients, the BullMQ queue and worker, Socket.IO)
 * register how to close themselves here. The server calls `shutdown()` on SIGINT/SIGTERM and the
 * test setup calls it after every test file, so nothing keeps the process alive afterwards.
 */
type Closer = () => Promise<unknown> | unknown;

const closers: Array<{ name: string; close: Closer }> = [];

export function onShutdown(name: string, close: Closer): void {
	closers.push({ name, close });
}

/** Close everything registered, newest first. Returns the names that failed to close. */
export async function shutdown(): Promise<string[]> {
	const failed: string[] = [];
	for (const { name, close } of closers.splice(0).reverse()) {
		try {
			await close();
		} catch {
			failed.push(name);
		}
	}
	return failed;
}
