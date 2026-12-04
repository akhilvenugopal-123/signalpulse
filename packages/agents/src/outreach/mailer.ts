/**
 * Sending approved emails. The pipeline only knows the Mailer interface; locally it's Mailpit
 * (a fake inbox at http://localhost:8025 that catches everything), and a real deployment would
 * plug in an email API the same way. Two guards sit in front of any mailer: merge fields must
 * all be filled, and in sandbox mode only reserved .example addresses can receive mail.
 */

export interface Recipient {
  name: string;
  email: string;
  title?: string;
}

export interface OutgoingEmail {
  from: Recipient;
  to: Recipient;
  subject: string;
  text: string;
  /** Extra headers, e.g. which campaign and lead the email belongs to. */
  headers?: Record<string, string>;
}

export interface Mailer {
  send(email: OutgoingEmail): Promise<{ messageId: string }>;
}

/** Sends through Mailpit's HTTP API (POST /api/v1/send). */
export function createMailpitMailer(baseUrl: string, fetchImpl: typeof fetch = fetch): Mailer {
  const endpoint = new URL("/api/v1/send", baseUrl).toString();
  return {
    async send(email) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          From: { Email: email.from.email, Name: email.from.name },
          To: [{ Email: email.to.email, Name: email.to.name }],
          Subject: email.subject,
          Text: email.text,
          ...(email.headers && { Headers: email.headers }),
        }),
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 200);
        throw new Error(`Mailpit answered ${response.status}${detail ? `: ${detail}` : ""}`);
      }
      const { ID } = (await response.json()) as { ID?: string };
      if (!ID) throw new Error("Mailpit didn't return a message id");
      return { messageId: ID };
    },
  };
}

/** Reserved for documentation and testing (RFC 2606), so it can never reach a real inbox. */
const SANDBOX_ADDRESS = /^[^@\s]+@([a-z0-9-]+\.)+example$/i;

/** Refuses any recipient outside the sandbox's .example domains. */
export function sandboxOnly(mailer: Mailer): Mailer {
  return {
    send(email) {
      if (!SANDBOX_ADDRESS.test(email.to.email)) {
        return Promise.reject(
          new Error(`Sandbox mode only sends to .example addresses, not ${email.to.email}`),
        );
      }
      return mailer.send(email);
    },
  };
}

const MERGE_FIELD = /\{\{\s*([a-z_]+)\s*\}\}/gi;

/**
 * Fills {{first_name}}-style fields. A field without a value is an error rather than a blank,
 * so an email never goes out reading "Hi {{first_name}}," or "Hi ,".
 */
export function fillMergeFields(text: string, values: Record<string, string>): string {
  const missing = new Set<string>();
  const filled = text.replace(MERGE_FIELD, (match, name: string) => {
    const value = values[name.toLowerCase()]?.trim();
    if (!value) missing.add(match);
    return value ?? match;
  });
  if (missing.size > 0) throw new Error(`No value for ${[...missing].join(", ")}`);
  return filled;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
