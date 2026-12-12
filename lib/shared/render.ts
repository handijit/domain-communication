import type { Format } from "@handijitcom/app-kit";
import {
  compileTemplate,
  escapeHtml,
  TemplateError,
} from "@handijitcom/doc-template";
import type { CompiledTemplate } from "@handijitcom/doc-template";

import type {
  Channel,
  Recipient,
  SenderProfile,
  TemplateSyntax,
  WhatsappSpec,
} from "../types/model";

/** The parts of a template that are written in the template language. */
type TemplateParts = {
  channel: Channel;
  syntax: TemplateSyntax;
  subject: string | null;
  body: string;
  html: string | null;
  whatsapp: WhatsappSpec | null;
};

/** A template's parts, each parsed and checked once by `@handijitcom/doc-template`. */
type CompiledParts = {
  subject: CompiledTemplate | null;
  body: CompiledTemplate;
  html: CompiledTemplate | null;
  params: CompiledTemplate[];
};

/** A message rendered from a template. */
type RenderedMessage = {
  subject: string | null;
  text: string;
  html: string | null;
  /** The WhatsApp template's body parameters, in order. */
  params: string[] | null;
  /** The fields without a value, each once, in order of appearance. */
  missing: string[];
};

/**
 * Parses and checks a template's parts: the text, the subject and the WhatsApp parameters as
 * plain text, the HTML with every value escaped. Throws doc-template's `TemplateError` (a
 * Turkish sentence with the line and column) for a part that cannot be rendered.
 */
const compileParts = (parts: TemplateParts): CompiledParts => {
  const text = (source: string): CompiledTemplate =>
    compileTemplate(source, { mode: "text", syntax: parts.syntax });
  return {
    subject: parts.subject === null ? null : text(parts.subject),
    body: text(parts.body),
    html:
      parts.html === null
        ? null
        : compileTemplate(parts.html, { mode: "html", syntax: parts.syntax }),
    params: (parts.whatsapp?.params ?? []).map(text),
  };
};

/** The fields a template reads, each once, in order: subject, text, HTML, then parameters. */
const fieldsOfParts = (compiled: CompiledParts): string[] => [
  ...new Set(
    [
      compiled.subject,
      compiled.body,
      compiled.html,
      ...compiled.params,
    ].flatMap((part) => (part === null ? [] : part.fields))
  ),
];

/**
 * The data a template is rendered with: the caller's fields, and the recipient under `recipient`
 * (`{{recipient.name}}`, `{{recipient.phone}}`, `{{recipient.email}}` and the recipient's own fields).
 */
const templateData = (
  data: Readonly<Record<string, unknown>>,
  recipient: Recipient
): Record<string, unknown> => ({
  ...data,
  recipient: {
    ...recipient.data,
    name: recipient.name,
    phone: recipient.phone,
    email: recipient.email,
  },
});

/**
 * The line every commercial message carries (Yönetmelik md. 8 and md. 9): who sends it and how
 * to refuse on the same channel. Null when the sender profile lacks either for the channel. A
 * WhatsApp template's text is the one Meta approved, so the line must be in that template; the
 * package adds nothing there and answers an empty line.
 */
const commercialFooter = (
  sender: SenderProfile | undefined,
  channel: Channel
): string | null => {
  if (channel === "whatsapp") return "";
  const identity = sender?.identity.trim() ?? "";
  const optOut = sender?.optOut[channel]?.trim() ?? "";
  return identity === "" || optOut === "" ? null : `${identity} ${optOut}`;
};

/**
 * A text with the commercial `footer` on a line of its own, unless the text already carries it.
 * An empty footer (none, or a WhatsApp template's) leaves the text as it is.
 */
const withFooter = (text: string, footer: string): string =>
  footer === "" || text.includes(footer) ? text : `${text}\n${footer}`;

/**
 * Renders a compiled template for one recipient. A commercial `footer` is added to the text
 * unless the text already carries it, and to the HTML unless the HTML already carries it
 * (escaped or as it is): an e-mail client shows the HTML, so each part is checked on its own.
 */
const renderParts = (
  compiled: CompiledParts,
  data: Readonly<Record<string, unknown>>,
  options: { format?: Format; today?: string; footer?: string } = {}
): RenderedMessage => {
  const missing = new Set<string>();
  const render = (part: CompiledTemplate): string => {
    const result = part.render(data, {
      ...(options.format === undefined ? {} : { format: options.format }),
      ...(options.today === undefined ? {} : { today: options.today }),
    });
    for (const field of result.missing) missing.add(field);
    return result.output;
  };
  const subject = compiled.subject === null ? null : render(compiled.subject);
  const body = render(compiled.body);
  let html = compiled.html === null ? null : render(compiled.html);
  const params =
    compiled.params.length === 0 ? null : compiled.params.map(render);
  const footer = options.footer ?? "";
  const text = withFooter(body, footer);
  const escaped = escapeHtml(footer);
  if (
    html !== null &&
    footer !== "" &&
    !html.includes(escaped) &&
    !html.includes(footer)
  )
    html = `${html}\n<p>${escaped}</p>`;
  return { subject, text, html, params, missing: [...missing] };
};

/** A template written for one recipient, or why it cannot be. */
type ComposedMessage =
  | { ok: true; message: RenderedMessage }
  /** doc-template refused the template with this data; `problem` is its sentence. */
  | { ok: false; reason: "render-error"; problem: string }
  /** Fields without a value: the caller's own (`missing-data`), else the recipient's. */
  | { ok: false; reason: "missing-data" | "missing-fields"; fields: string[] };

/**
 * Writes a template for one recipient with the caller's data. A template doc-template refuses
 * with this data (`TemplateError`: a format over a value it cannot take, a number that is not a
 * safe integer) is an answer, not a throw, so one message's template cannot stop the work around
 * it. Fields without a value are told apart: one the template reads straight from the caller's
 * data (outside `recipient`, not an item of a list) is missing for every recipient alike
 * (`missing-data`, with those fields); anything else is this recipient's gap (`missing-fields`).
 */
const composeMessage = (
  parts: TemplateParts,
  data: Readonly<Record<string, unknown>>,
  recipient: Recipient,
  options: { format?: Format; today?: string; footer?: string } = {}
): ComposedMessage => {
  let compiled: CompiledParts;
  let message: RenderedMessage;
  try {
    compiled = compileParts(parts);
    message = renderParts(compiled, templateData(data, recipient), options);
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    return { ok: false, reason: "render-error", problem: error.message };
  }
  if (message.missing.length === 0) return { ok: true, message };
  const read = new Set(fieldsOfParts(compiled));
  const own = message.missing.filter(
    (field) => read.has(field) && !field.startsWith("recipient.")
  );
  return own.length > 0
    ? { ok: false, reason: "missing-data", fields: own }
    : { ok: false, reason: "missing-fields", fields: message.missing };
};

export {
  commercialFooter,
  compileParts,
  composeMessage,
  fieldsOfParts,
  renderParts,
  templateData,
  withFooter,
};
export type { CompiledParts, ComposedMessage, RenderedMessage, TemplateParts };
