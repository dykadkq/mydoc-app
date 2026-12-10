/** Delivery of passwords and one-time codes to WhatsApp. MyDoc already sends WhatsApp messages through Green API. */

export interface MessageSender {
  /** `none` means nothing is configured: in demo mode the code is shown on screen instead. */
  readonly channel: 'whatsapp' | 'none';
  send(phone: string, text: string): Promise<boolean>;
}

export class NoopSender implements MessageSender {
  readonly channel = 'none' as const;
  async send(): Promise<boolean> {
    return false;
  }
}

/** https://green-api.com/docs/api/sending/SendMessage/ */
export class GreenApiSender implements MessageSender {
  readonly channel = 'whatsapp' as const;
  private base: string;
  private fetchImpl: typeof fetch;

  constructor(instanceId: string, token: string, apiUrl = 'https://api.green-api.com', fetchImpl?: typeof fetch) {
    this.base = `${apiUrl.replace(/\/+$/, '')}/waInstance${instanceId}/sendMessage/${token}`;
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async send(phone: string, text: string): Promise<boolean> {
    try {
      const res = await this.fetchImpl(this.base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: `${phone}@c.us`, message: text }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}

/**
 * Demo mode: real WhatsApp messages go only to the team's own numbers. Demo data uses made-up numbers,
 * and some of them may belong to real people, who must not get codes from a hackathon demo.
 */
export class AllowListSender implements MessageSender {
  readonly channel: 'whatsapp' | 'none';
  private inner: MessageSender;
  private allow: Set<string>;

  constructor(inner: MessageSender, allow: string[]) {
    this.inner = inner;
    this.allow = new Set(allow);
    this.channel = inner.channel;
  }

  async send(phone: string, text: string): Promise<boolean> {
    return this.allow.has(phone) ? this.inner.send(phone, text) : false;
  }
}
