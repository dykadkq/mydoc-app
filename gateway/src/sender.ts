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
