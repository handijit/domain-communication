import { newId } from "@handijitcom/data";
import type {
  ConsentPort,
  ConsentQuery,
  MessageSender,
  OutgoingMessage,
  SendResult,
  TaskPort,
  TaskRef,
  TaskRequest,
} from "@handijitcom/domain-communication";

/** Options of `createFakeSender`. */
type FakeSenderOptions = {
  /** What the sender answers; default `sent`. A function sees the message. */
  answer?: SendResult | ((message: OutgoingMessage) => SendResult);
  /** Answers with a promise, as a sender over a provider's API does. */
  async?: boolean;
};

/** A message add-on's sender that keeps every message it is given. */
type FakeSender = MessageSender & {
  /** The messages, in the order they were handed over. */
  readonly sent: readonly OutgoingMessage[];
  /** The last message, or undefined. */
  readonly last: () => OutgoingMessage | undefined;
};

/**
 * A stand-in for the message add-on's sender, for a program's tests: keeps the messages and
 * answers `sent` with a provider id (or what `answer` says), synchronously or with a promise.
 */
const createFakeSender = (options: FakeSenderOptions = {}): FakeSender => {
  const sent: OutgoingMessage[] = [];
  return {
    sent,
    last: () => sent.at(-1),
    send: (message) => {
      sent.push(message);
      const { answer } = options;
      const result: SendResult =
        answer === undefined
          ? { status: "sent", providerRef: `fake-${sent.length}` }
          : typeof answer === "function"
            ? answer(message)
            : answer;
      return options.async === true ? Promise.resolve(result) : result;
    },
  };
};

/** A consent register in memory. */
type MemoryConsent = ConsentPort & {
  /** The addresses (E.164 or e-mail) that gave consent, on every channel. */
  readonly granted: Set<string>;
  /** Every question asked, in order. */
  readonly asked: readonly ConsentQuery[];
};

/**
 * An in-memory consent register: a commercial message may go to an address in `granted`
 * (filled from `addresses`), on any channel and recipient type.
 */
const createMemoryConsent = (
  addresses: Iterable<string> = []
): MemoryConsent => {
  const granted = new Set(addresses);
  const asked: ConsentQuery[] = [];
  return {
    granted,
    asked,
    allows: (query) => {
      asked.push(query);
      return granted.has(query.to);
    },
  };
};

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

export { createFakeSender, createMemoryConsent, createMemoryTasks };
export type { FakeSender, FakeSenderOptions, MemoryConsent, MemoryTasks };
