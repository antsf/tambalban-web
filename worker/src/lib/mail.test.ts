import { describe, expect, it } from "vitest";
import { sendSmtp } from "./mail";

/** A submission server: greets, then answers each thing written with the next reply (a list arrives in pieces). */
function server(replies: (string | string[])[]) {
  const sent: string[] = [];
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const answer = () => {
    for (const piece of [replies.shift() ?? []].flat()) out.enqueue(new TextEncoder().encode(piece));
  };
  const readable = new ReadableStream<Uint8Array>({ start(c) { out = c; answer(); } });
  const writable = new WritableStream<Uint8Array>({ write(chunk) { sent.push(new TextDecoder().decode(chunk)); answer(); } });
  return { socket: { readable, writable }, sent };
}
const accepting = () => ["220 smtp.gmail.com ESMTP\r\n", ["250-smtp.gmail.com\r\n250-SIZE 35882577\r\n25", "0 SMTPUTF8\r\n"], "235 ok\r\n", "250 ok\r\n", "250 ok\r\n", "354 go\r\n", "250 queued\r\n"];
const auth = { user: "tambalban@example.com", pass: "abcdefghijklmnop" };
const letter = { to: "orang@example.com", subject: "Halo", text: "Baris satu\n.titik di awal\nAkhir" };

describe("sendSmtp", () => {
  it("logs in and hands over the message", async () => {
    const s = server(accepting());
    await sendSmtp(s.socket, auth, letter);
    const login = "AHRhbWJhbGJhbkBleGFtcGxlLmNvbQBhYmNkZWZnaGlqa2xtbm9w"; // \0 user \0 password, encoded with the base64 command
    expect(s.sent.slice(0, 5)).toEqual(["EHLO tambalban.dpdns.org\r\n", `AUTH PLAIN ${login}\r\n`, "MAIL FROM:<tambalban@example.com>\r\n", "RCPT TO:<orang@example.com>\r\n", "DATA\r\n"]);
    expect(s.sent[5]).toContain("From: TambalBan <tambalban@example.com>\r\nTo: <orang@example.com>\r\nSubject: Halo\r\n");
    expect(s.sent[5]).toContain("\r\n\r\nBaris satu\r\n..titik di awal\r\nAkhir\r\n.\r\n");
    expect(s.sent[6]).toBe("QUIT\r\n");
  });

  it("stops when the login is refused", async () => {
    const s = server(["220 hi\r\n", "250 ok\r\n", "535-5.7.8 Username and Password not accepted\r\n535 5.7.8 support.google.com\r\n"]);
    await expect(sendSmtp(s.socket, auth, letter)).rejects.toThrow("535");
    expect(s.sent).toHaveLength(2);
  });

  it("gives up when the server hangs up", async () => {
    const socket = { readable: new ReadableStream<Uint8Array>({ start: (c) => c.close() }), writable: new WritableStream<Uint8Array>() };
    await expect(sendSmtp(socket, auth, letter)).rejects.toThrow("closed");
  });

  it("refuses an address that could add commands", async () => {
    const s = server(accepting());
    await expect(sendSmtp(s.socket, auth, { ...letter, to: "a@b.co>\r\nRCPT TO:<x@y.co" })).rejects.toThrow("address");
    expect(s.sent).toEqual([]);
  });
});
