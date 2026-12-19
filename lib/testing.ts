// The testing entry: an in-memory stand-in for the service's tasks port and the service as a
// screen reaches it, for a program's own tests of its triggers and scores. It imports neither
// Node nor Electron.
import { asCommunicationClient } from "./testing/as-client";
import { createMemoryTasks } from "./testing/memory-ports";

export { asCommunicationClient, createMemoryTasks };
export type { MemoryTasks } from "./testing/memory-ports";
