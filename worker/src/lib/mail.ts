import type { Env } from "./env";

/*
 * Mail goes out through Gmail's SMTP server with an app password: free (about 500 a day) and no
 * domain needed. shortcut: one mail per connection and no retry; move to a mail API once there is a domain.
 */

interface Duplex {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}
interface Letter {
  to: string;
  subject: string;
  text: string;
}

/** One plain-text mail over an open TLS connection to a submission server. */
export async function sendSmtp(socket: Duplex, auth: { user: string; pass: string }, mail: Letter): Promise<void> {
  if (/[\r\n<>]/.test(mail.to)) throw new Error("bad address"); // would add SMTP commands or headers
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let received = "";

  /** A reply ends at its first line "ddd " (lines before it are "ddd-"). */
  async function expectReply(code: number): Promise<void> {
    let last: RegExpExecArray | null;
    while (!(last = /^(\d{3}) .*\r\n/m.exec(received))) {
      const { value, done } = await reader.read();
      if (done) throw new Error("mail server closed the connection");
      received += decoder.decode(value, { stream: true });
    }
    received = received.slice(last.index + last[0].length);
    if (Number(last[1]) !== code) throw new Error(`mail server answered ${last[1]}`); // never its text: it can echo the address
  }
  async function say(line: string, code: number): Promise<void> {
    await writer.write(encoder.encode(`${line}\r\n`));
    await expectReply(code);
  }

  await expectReply(220);
  await say("EHLO tambalban.dpdns.org", 250);
  await say(`AUTH PLAIN ${btoa(`\0${auth.user}\0${auth.pass}`)}`, 235);
  await say(`MAIL FROM:<${auth.user}>`, 250);
  await say(`RCPT TO:<${mail.to}>`, 250);
  await say("DATA", 354);
  const message = [
    `From: TambalBan <${auth.user}>`,
    `To: <${mail.to}>`,
    `Subject: ${mail.subject}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    mail.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, ".."), // a lone "." would end the message
  ].join("\r\n");
  await say(`${message}\r\n.`, 250);
  await writer.write(encoder.encode("QUIT\r\n"));
}

export async function sendMail(env: Env, to: string, subject: string, text: string): Promise<void> {
  const { connect } = await import("cloudflare:sockets"); // exists only in the Workers runtime
  const socket = connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on", allowHalfOpen: false });
  try {
    const auth = { user: env.GMAIL_USER!, pass: env.GMAIL_APP_PASSWORD!.replace(/\s/g, "") }; // Google shows it in groups of four
    await sendSmtp(socket, auth, { to, subject, text });
  } finally {
    await socket.close().catch(() => {});
  }
}
