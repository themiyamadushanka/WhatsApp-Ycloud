# WhatsApp auto-reply for YCloud

Send **Hi**, **test** or **menu** to see three WhatsApp reply buttons. Tap each one for a text response and send **menu** to reopen. Other requests get a short acknowledgment. This menu is a session reply within the 24-hour customer service window. No outbound template is registered. Change the wording in [reply.js](reply.js). The function also receives the incoming message for future rules or an LLM. This version has no AI, database or external packages.

## Connect YCloud

1. Deploy the main branch as a Render Node web service with Node 24, build command `npm ci && npm test`, start command `npm start` and health path `/health`.
2. In the [YCloud console](https://www.ycloud.com/console), open **Developers → Webhook → Add Endpoints**. Use the Render HTTPS service URL with `/webhook` appended. Subscribe to **whatsapp.inbound_message.received** and save. Locate this endpoint's signing secret.
3. In **Render → Environment**, add `YCLOUD_API_KEY` from YCloud Developers and `YCLOUD_WEBHOOK_SECRET` from the endpoint. Keep both private. By default the bot replies on every number that receives events through this endpoint. To limit it to one business number, set `WHATSAPP_NUMBER` to that number including the country code and + sign before activating.
4. Save and redeploy. Check that `GET /health` shows `"configured":true`. This checks that both settings are present. To verify delivery, ensure the webhook is active, send a WhatsApp message to the business from a separate number and check for one reply. Check YCloud message logs if it doesn't arrive.

## Run locally

With Node 24 installed, run `npm ci` and `npm test`. The tests use a fake sender. For a local server, copy `.env.example` to `.env`, add your own credentials and run `npm start`. The default port is 3000. YCloud needs a publicly reachable HTTPS endpoint.

## Limits of the first version

- The server verifies YCloud signatures against the raw body and rejects timestamps over five minutes away. It ignores reactions, system events, welcome requests and delivery updates. It doesn't download attachments.
- It acknowledges the webhook after YCloud accepts the outgoing message for delivery. Failed requests allow webhook retries. An API timeout after acceptance can cause a duplicate.
- Duplicate message IDs are remembered for 24 hours in one running process. A restart clears them. Free Render services can sleep, delaying the first reply. Use durable deduplication and a queue before scaling or adding slow AI calls.

[YCloud webhook guide](https://docs.ycloud.com/en/api-reference/guides/api-fundamentals/implement-a-webhook-receiver) · [Sending WhatsApp messages](https://docs.ycloud.com/en/api-reference/guides/whatsapp-platform/send-whatsapp-message)
