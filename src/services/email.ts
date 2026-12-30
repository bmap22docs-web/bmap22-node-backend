import { config } from '../config.js';

export class EmailService {
  configured() {
    return Boolean(config.gmail.senderEmail && config.gmail.clientId && config.gmail.clientSecret && config.gmail.refreshToken);
  }

  async send(to: string, subject: string, text: string): Promise<boolean> {
    if (!this.configured()) return false;
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.gmail.clientId!, client_secret: config.gmail.clientSecret!, refresh_token: config.gmail.refreshToken!, grant_type: 'refresh_token' }),
    });
    if (!tokenResponse.ok) return false;
    const token = (await tokenResponse.json() as { access_token?: string }).access_token;
    if (!token) return false;
    const raw = Buffer.from(`To: ${to}\r\nFrom: ${config.gmail.senderEmail}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}`).toString('base64url');
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ raw }),
    });
    return response.ok;
  }
}
export const emailService = new EmailService();
