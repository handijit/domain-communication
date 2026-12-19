import { newId } from "@handijitcom/data";
import type {
  TaskPort,
  TaskRef,
  TaskRequest,
} from "@handijitcom/domain-communication";

/** A tasks port that remembers what it opened, each with a new id. */
type MemoryTasks = TaskPort & { readonly opened: (TaskRequest & TaskRef)[] };

/** An in-memory tasks port (`@handijitcom/domain-reminder`'s place in a program). */
const createMemoryTasks = (type = "reminder.task"): MemoryTasks => {
  const opened: (TaskRequest & TaskRef)[] = [];
  return {
    opened,
    open: (task) => {
      const ref = { type, id: newId() };
      opened.push({ ...task, ...ref });
      return ref;
    },
  };
};

export { createMemoryTasks };
export type { MemoryTasks };
