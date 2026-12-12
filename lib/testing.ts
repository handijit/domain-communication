// The testing entry: in-memory stand-ins for the service's ports (the message add-on's sender,
// the consent register and the program's tasks) and the service as a screen reaches it, for a
// program's own tests of its triggers, campaigns and scores. It imports neither Node nor Electron.
import { asCommunicationClient } from "./testing/as-client";
import {
  createFakeSender,
  createMemoryConsent,
  createMemoryTasks,
} from "./testing/memory-ports";

export {
  asCommunicationClient,
  createFakeSender,
  createMemoryConsent,
  createMemoryTasks,
};
export type {
  FakeSender,
  FakeSenderOptions,
  MemoryConsent,
  MemoryTasks,
} from "./testing/memory-ports";
