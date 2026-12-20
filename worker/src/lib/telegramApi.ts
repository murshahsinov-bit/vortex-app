export interface TgInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

export async function tgCall<T = unknown>(botToken: string, method: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json() as { ok: boolean; result: T; description?: string };
  if (!data.ok) {
    throw new Error(`Telegram API ${method} failed: ${data.description || 'unknown error'}`);
  }
  return data.result;
}

export async function sendMessage(botToken: string, chatId: number | string, text: string, extra: Record<string, unknown> = {}) {
  return tgCall(botToken, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...extra });
}

export async function answerCallbackQuery(botToken: string, callbackQueryId: string, text = '', showAlert = false) {
  return tgCall(botToken, 'answerCallbackQuery', { callback_query_id: callbackQueryId, text, show_alert: showAlert });
}

export async function editMessageText(botToken: string, chatId: number | string, messageId: number, text: string, extra: Record<string, unknown> = {}) {
  return tgCall(botToken, 'editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', ...extra });
}

export async function setWebhook(botToken: string, url: string, secretToken?: string) {
  return tgCall(botToken, 'setWebhook', { url, secret_token: secretToken, drop_pending_updates: false, allowed_updates: ['message', 'callback_query'] });
}
