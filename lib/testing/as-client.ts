import { createLocalClient } from "@handijitcom/data";
import type {
  CommunicationApi,
  CommunicationClient,
  CommunicationMethod,
} from "@handijitcom/domain-communication";
import {
  COMMUNICATION_API_METHODS,
  COMMUNICATION_ERROR_REVIVERS,
  COMMUNICATION_WRITE_METHODS,
} from "@handijitcom/domain-communication";

/**
 * The service as a screen calls it, through `@handijitcom/data`'s local client: every call goes
 * through the dispatcher and a structured clone, as an IPC round trip makes it, and a refusal
 * comes back as an `CommunicationError` with its code and fields. For tests, stories and a
 * single-process host; `readOnly` refuses the writes as an expired program does.
 */
const asCommunicationClient = (
  api: CommunicationApi,
  { readOnly }: { readOnly?: () => boolean } = {}
): CommunicationClient =>
  createLocalClient<CommunicationApi, CommunicationMethod>({
    methods: COMMUNICATION_API_METHODS,
    service: api,
    writes: COMMUNICATION_WRITE_METHODS,
    errors: COMMUNICATION_ERROR_REVIVERS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

export { asCommunicationClient };
