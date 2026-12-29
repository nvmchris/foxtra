// Firefox's own automation protocol, for scripts in the browser window. WebDriver BiDi
// cannot run those before Firefox 141 or so; Marionette can in every supported version.
import { once } from "node:events";
import { connect } from "node:net";

/** Messages are `<bytes>:<json>`; returns the complete ones and the unread rest. */
function parse(buffer) {
  const messages = [];
  let rest = buffer;
  for (;;) {
    const colon = rest.indexOf(":");
    if (colon < 0) break;
    const end = colon + 1 + Number(rest.subarray(0, colon));
    if (rest.length < end) break;
    messages.push(JSON.parse(rest.subarray(colon + 1, end).toString()));
    rest = rest.subarray(end);
  }
  return { messages, rest };
}

export async function connectMarionette(port, timeoutMs) {
  const socket = connect(port, "127.0.0.1");
  await once(socket, "connect");
  const pending = new Map();
  let buffer = Buffer.alloc(0);
  let nextId = 0;
  socket.on("data", (chunk) => {
    const { messages, rest } = parse(Buffer.concat([buffer, chunk]));
    buffer = rest;
    for (const message of messages) {
      // Anything else is the greeting.
      if (!Array.isArray(message)) continue;
      const [, id, error, result] = message;
      const call = pending.get(id);
      pending.delete(id);
      if (error) call?.reject(new Error(`${call.name}: ${error.error}: ${error.message}`));
      else call?.resolve(result);
    }
  });
  const send = (name, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => reject(new Error(`${name}: no answer`)), timeoutMs);
      const done = (settle) => (value) => {
        clearTimeout(timer);
        settle(value);
      };
      pending.set(id, { name, resolve: done(resolve), reject: done(reject) });
      const body = JSON.stringify([0, id, name, params]);
      socket.write(`${Buffer.byteLength(body)}:${body}`);
    });
  return { send, close: () => socket.destroy() };
}
