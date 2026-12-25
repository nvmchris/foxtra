// Safe to import from any script: content scripts, pages and background.

/**
 * A feature adds its messages here, as `"<feature id>/<name>": (data: D) => Reply`:
 *
 *     declare module "../core/messaging" {
 *       interface Messages {
 *         "my-feature/count": (data: { windowId: number }) => number;
 *       }
 *     }
 */
// biome-ignore lint/suspicious/noEmptyInterface: an interface, so that features can extend it.
export interface Messages {}

export type MessageType = keyof Messages & string;
type Data<K extends MessageType> = Messages[K] extends (data: infer D) => unknown ? D : never;
type Reply<K extends MessageType> = Messages[K] extends (data: never) => infer R ? R : never;

/** Handlers run in the background. Validate `data` if a content script (`sender.tab`) sends it. */
export type MessageHandlers = {
  [K in MessageType]?: (
    data: Data<K>,
    sender: browser.runtime.MessageSender,
  ) => Reply<K> | Promise<Reply<K>>;
};

export type Envelope = { ok: true; value: unknown } | { ok: false; error: string };

let local:
  | ((message: unknown, sender: browser.runtime.MessageSender) => Promise<Envelope>)
  | undefined;

/** The background page gets no messages from itself, so its own sends go to this handler. */
export function answerLocally(handler: typeof local) {
  local = handler;
}

/** Sends a message to the background and resolves with the handler's reply or throws its error. */
export async function send<K extends MessageType>(type: K, data: Data<K>): Promise<Reply<K>> {
  const message = { type, data };
  const answer: Envelope | undefined = local
    ? await local(message, {})
    : await browser.runtime.sendMessage(message);
  if (!answer) throw new Error(`No answer to "${type}"`);
  if (!answer.ok) throw new Error(answer.error);
  return answer.value as Reply<K>;
}
