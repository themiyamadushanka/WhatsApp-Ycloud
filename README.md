# Omixelo WhatsApp studio

Open the service root to design a welcome message and zero to three quick replies. Visitors can try the example locally without contacting WhatsApp or Gemini. Click a button row to change its name, answer or keywords. Type **menu** to reopen the choices.

## Test and publish

1. Sign in with the studio password. Signed-in chat uses the existing Gemini pool for open questions. Exact keywords and button taps use your configured answers. Restart the test using the arrow in the preview. Editing a field also restarts the preview.
2. Open **Agent settings** to edit the business name and instructions. Put approved product, price and policy facts here. Avoid including credentials. Test the draft in **Voice** with a microphone and HTTPS or localhost. The browser streams audio to the pool for up to three minutes. Use headphones to avoid feedback. This is a browser test only. WhatsApp calls require a separate WebRTC integration and an eligible number.
3. **Publish changes** applies one configuration to all connected WhatsApp numbers allowed by this installation. The Gemini switch controls live WhatsApp text only and starts off. Get appropriate permission before sending real customer messages to a model. The Gemini provider's applicable terms and charges apply.
4. Use **… → Export settings** for a backup. **Copy for Render** copies the settings as JSON for the server's BOT_CONFIG startup variable. Drafts use local browser storage. Signing out clears the draft. Load published settings to discard a stale draft.

## Run

Use Node 24. Run `npm ci`, `npm test`, copy `.env.example` to `.env` and run `npm start`. HTTP listens on PORT or 3000. On Render use build command `npm ci && npm test`, start command `npm start`, health path `/health`. Health shows whether both YCloud variables are present.

- **Access.** Use a strong generated ADMIN_PASSWORD or set STUDIO_PASSWORD_SHA256 to the lowercase SHA-256 hex digest of a random high-entropy password. The plain environment setting takes precedence. Without either, publishing, voice and model access are locked. Use HTTPS. Sessions expire in eight hours or when the process restarts.
- **Pool.** Set the same random YCLOUD_BRIDGE_TOKEN on the studio and the separate WhResponse Gemini service. The service URL is in bot.js. That service owns the Google keys. The studio uses only its scoped /ycloud/chat and /ycloud/live endpoints. The browser receives a single-use voice ticket, never the pool secret. Text and audio use the same draft instructions. One voice preview at a time.
- **Storage.** The default local settings file is .bot.json. Change BOT_FILE to a path on a persistent volume if available. Free Render files disappear on sleep or redeploy. Keep a backup and set BOT_CONFIG to restore the desired settings on startup.
- **WhatsApp.** In YCloud Developers → Webhook add the HTTPS URL ending in /webhook for whatsapp.inbound_message.received. Set YCLOUD_API_KEY and YCLOUD_WEBHOOK_SECRET on this service. Optionally set WHATSAPP_NUMBER to a single business number in E.164 format. Verify with a second phone. No paid templates or outbound campaigns are created.

## Conversation behavior

The first greeting opens the menu. Each explicit menu or test command reopens it. Buttons and typed labels or exact comma-separated keywords get a direct answer. Open-ended text can use the pool with six recent exchanges. Without a model answer the backup reply is suppressed if already present in recent history. Media files are never downloaded. A waiting message in the preview does not assign a human agent.

The server checks the raw YCloud signature, groups requests by business and customer, and remembers successful inbound IDs for 24 hours. Conversation history expires after 30 idle minutes. Both are bounded to this running process and reset on restart. A delayed response or reboot can still cause duplicate delivery. A short model timeout protects WhatsApp webhook latency, so a cold pool can trigger the backup. YCloud acceptance is separate from final delivery. Before wider rollout add durable deduplication and a queue.
