# Omixelo WhatsApp studio

Open the service root to design a welcome message and zero to three quick replies. Visitors can try the example locally without contacting WhatsApp or Gemini. Click a button row to change its name, answer or keywords. Type **menu** to reopen the choices.

## Test and publish

1. Select **Email me a sign-in link** and open the one-use link in the Omixelo team inbox within ten minutes. The link expires on restart. Only the original Render instance sends links. Keep access to this inbox restricted to Studio administrators. Signed-in chat uses the same Gemini pool as WhatsApp. Try a greeting, tap a suggestion and ask a follow-up in your own words. Restart the test using the arrow in the preview. Editing a field also restarts the preview.
2. Open **Agent settings** to edit the business name and instructions. Put approved product, price and policy facts here. Avoid including credentials. Test the draft in **Voice** with a microphone and HTTPS or localhost. The browser streams audio to the pool for up to three minutes. Use headphones to avoid feedback. This is a browser test only. WhatsApp calls require a separate WebRTC integration and an eligible number.
3. **Publish changes** applies one configuration to all connected WhatsApp numbers allowed by this installation. Gemini is on by default when the bridge is configured. Disable it in Agent settings and publish to use only local replies. Get appropriate permission before sending real customer messages to a model. The Gemini provider's applicable terms and charges apply.
4. Use **… → Export settings** for a backup. **Copy for Render** copies the settings as JSON for the server's BOT_CONFIG startup variable. Drafts use local browser storage. Signing out clears the draft. Load published settings to discard a stale draft.

## Run

Use Node 24. Run `npm ci`, `npm test`, copy `.env.example` to `.env` and run `npm start`. HTTP listens on PORT or 3000. On Render use build command `npm ci && npm test`, start command `npm start`, health path `/health`. Health shows whether both YCloud variables are present.

- **Access.** Use a strong generated ADMIN_PASSWORD or set STUDIO_PASSWORD_SHA256 to the lowercase SHA-256 hex digest of a random high-entropy password. The plain environment setting takes precedence. Without either, publishing, voice and model access are locked. Use HTTPS. Sessions expire in eight hours or when the process restarts.
- **Pool.** Set the same random YCLOUD_BRIDGE_TOKEN on the studio and the separate WhResponse Gemini service. The service URL is in bot.js. That service owns the Google keys. The studio uses only its scoped /ycloud/chat and /ycloud/live endpoints. The browser receives a single-use voice ticket, never the pool secret. Text and audio use the same draft instructions. One voice preview at a time.
- **Storage.** The default local settings file is .bot.json. Change BOT_FILE to a path on a persistent volume if available. Free Render files disappear on sleep or redeploy. Keep a backup and set BOT_CONFIG to restore the desired settings on startup.
- **WhatsApp.** In YCloud Developers → Webhook add the HTTPS URL ending in /webhook for whatsapp.inbound_message.received. Set YCLOUD_API_KEY and YCLOUD_WEBHOOK_SECRET on this service. Optionally set WHATSAPP_NUMBER to a single business number in E.164 format. Verify with a second phone. No paid templates or outbound campaigns are created.

## Conversation behavior

Every text, caption and button tap goes to Gemini with up to six recent exchanges when enabled. Configured answers provide business facts. Greetings, general answers and open questions use plain text. When the agent asks the customer to pick between specific alternatives, it can attach two or three short choices. A request for **menu** shows the configured buttons with a generated introduction. Clear all buttons for text-only answers. Local rules handle greetings, keywords and menu choices if AI is disabled or unavailable. Without a model answer the backup reply is suppressed if already present in recent history. For a captionless sticker, photo, video, document or audio clip, Gemini receives only the attachment type with the recent conversation. The bot acknowledges it without claiming to see or hear it. Media files are never downloaded. A waiting message in the preview does not assign a human agent.

The server checks the raw YCloud signature, groups requests by business and customer, and remembers successful inbound IDs for 24 hours. Conversation history expires after 30 idle minutes. Both are bounded to this running process and reset on restart. A delayed response or reboot can still cause duplicate delivery. A temporary generation failure gets one plain-text retry within the same 65-second deadline, before submitting any WhatsApp reply. YCloud may retry while the response is pending. YCloud acceptance is separate from final delivery. Before wider rollout add durable deduplication and a queue.

## Omixelo chat knowledge

The server loads a local [company profile](omixelo-company-profile.md) from [whatsapp-call-bot at aaad09b](https://github.com/themiyamadushanka/whatsapp-call-bot/blob/aaad09b/omixelo-company-profile.md). Chat uses it when the business name matches Omixelo, ignoring case and surrounding spaces. Published edits take priority. Update the local file and redeploy to refresh it. Large drafts can leave room for only part of the profile in the 12,000-character prompt.

## Omixelo sales on the single-number service

This is the original YCloud webhook on main. It uses the existing Gemini bridge in sales mode for Omixelo WhatsApp ending 4455. The call system and other numbers keep their existing routes. Set SALES_DISABLED=1 to return this number to the earlier conversation handler. Keep AI enabled and the existing bridge token configured for sales mode.

Open Studio, sign in, and choose Sales to see recent customer requests, stage, paused chats, quote details and email status. Pause AI before replying manually in WhatsApp. Resume AI when finished. Paused messages are recorded and never replayed. The pricing editor updates future quotes only. The signed-in chat preview uses the current catalogue and simulates the intake without writing leads or sending messages.

The displayed LKR package prices are regular prices. Online store and AI ranges are estimates. Review catalog.js for the approved add-ons. The server calculates all amounts. An order reference records an inquiry and does not confirm payment, delivery or a contract.

The call assistant's contact endpoint receives an internal email request on purchase interest, price acceptance, confirmed submission or escalation. Check delivery means the response was ambiguous. Verify the inbox before using Retry email. Never log full provider bodies. Email delivery is distinct from WhatsApp delivery.

Free Render uses ephemeral SQLite in .sales.sqlite, including recent messages, quote snapshots, status, rate edits, delivery records and pauses. Spin-down, restart or redeploy can clear all of these. Keep received emails for follow-up. To use a persistent volume later, set SALES_FILE to a private writable path on that volume. Run a single instance. The SQLite file contains customer data and should never be committed. Run npm test with Node 24 for simulated requests.
