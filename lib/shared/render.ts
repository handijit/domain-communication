import type { Format } from "@handijitcom/app-kit";
import { compileTemplate } from "@handijitcom/doc-template";
import type { CompiledTemplate } from "@handijitcom/doc-template";

import type { Recipient, TemplateSyntax } from "../types/model";

/** The parts of a template that are written in the template language. */
type TemplateParts = {
  syntax: TemplateSyntax;
  subject: string | null;
  body: string;
  html: string | null;
};

/** A template's parts, each parsed and checked once by `@handijitcom/doc-template`. */
type CompiledParts = {
  subject: CompiledTemplate | null;
  body: CompiledTemplate;
  html: CompiledTemplate | null;
};

/** A message rendered from a template: the text the user copies or prints. */
type RenderedMessage = {
  subject: string | null;
  text: string;
  html: string | null;
  /** The fields without a value, each once, in order of appearance. */
  missing: string[];
};

/**
 * Parses and checks a template's parts: the text and the subject as plain text, the HTML with
 * every value escaped. Throws doc-template's `TemplateError` (a Turkish sentence with the line
 * and column) for a part that cannot be rendered.
 */
const compileParts = (parts: TemplateParts): CompiledParts => ({
  subject:
    parts.subject === null
      ? null
      : compileTemplate(parts.subject, { mode: "text", syntax: parts.syntax }),
  body: compileTemplate(parts.body, { mode: "text", syntax: parts.syntax }),
  html:
    parts.html === null
      ? null
      : compileTemplate(parts.html, { mode: "html", syntax: parts.syntax }),
});

/** The fields a template reads, each once, in order: subject, text, then HTML. */
const fieldsOfParts = (compiled: CompiledParts): string[] => [
  ...new Set(
    [compiled.subject, compiled.body, compiled.html].flatMap((part) =>
      part === null ? [] : part.fields
    )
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

/** Renders a compiled template with the data. */
const renderParts = (
  compiled: CompiledParts,
  data: Readonly<Record<string, unknown>>,
  options: { format?: Format; today?: string } = {}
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
  const text = render(compiled.body);
  const html = compiled.html === null ? null : render(compiled.html);
  return { subject, text, html, missing: [...missing] };
};

export { compileParts, fieldsOfParts, renderParts, templateData };
export type { CompiledParts, RenderedMessage, TemplateParts };
