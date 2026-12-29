# Omixelo customer desk

This branch keeps the original single-number Studio on `npm start`. The multi-business app is a separate entry point with its own database, accounts and webhook URLs. The old webhook, credentials and chat history are never imported automatically.

## Local launch

Use Node 24 from the repository root.

```sh
npm ci
npm test
npm run desk
```

Open http://127.0.0.1:3100. The first run writes a random initial password for **admin** and a separate encryption key to the ignored owner-only file `.env.desk-local`. Keep the key with your private backups. Data stays in `.platform-data/` across restarts. Run one local process at a time. Change the password from Account after first login. The initial password stops working when you change it.

The local launch uses PGlite and binds to loopback. External webhooks require a reachable HTTPS service. No real accounts, orders or messages are seeded. Automated tests exercise both channels without real customer traffic.

## Hosted staging

Use a separate Render service on `feature/multi-business`, with `npm ci && npm test`, `npm run platform` and health check `/health`. Use the same code on a separate worker with `npm run worker` if needed. Set `DESK_EXTERNAL_WORKER=1` on the web process only if that worker is running. The default single service processes jobs serially, so an always-on service is important.

Set these private environment variables for staging.

| Variable | Purpose |
|---|---|
| DESK_DATABASE_URL | Dedicated PostgreSQL connection with TLS and permission to create the private desk schema. A Supabase server connection is compatible. Keep this schema out of public APIs. |
| DESK_SCHEMA_READY | Set to 1 after separately applying platform/schema.sql. The runtime role then needs schema usage, table CRUD and sequence usage only. |
| DESK_KEY | Stable 32-byte random key encoded in base64, e.g. generated with `openssl rand -base64 32`. Use the same secret on all instances. |
| DESK_ADMIN, DESK_PASSWORD | First platform login only. Use a random password with at least 12 characters. These are unnecessary after the first admin exists. |
| YCLOUD_BRIDGE_TOKEN | Existing shared credential for the WhResponse chat bridge. Google keys stay on the Gemini service. Without the bridge AI activation is disabled. |

Leave DESK_LOCAL unset when hosting. Serve only over HTTPS. Sessions have an eight-hour lifetime. The database is accessed only by the server. Tenant restrictions are enforced in application queries and composite foreign keys. The shared database role can read all businesses. Restrict its access and enable database and backup encryption. Application-level AES-GCM protects each channel's provider key and signing secret, bound to the business and channel IDs. Messages and knowledge are ordinary database content.

## Onboard a seller

1. In Businesses, create a business with one owner login, temporary password, plan name and monthly allowance. Share access privately. The owner can rotate the password under Account. There is no automatic external billing.
2. Sign in as the owner. In Channels choose Add channel. Keep the dialog open, copy the webhook URL and register it in the seller's YCloud account. Use an independent endpoint for each number or Page. Set the matching inbound and status event subscriptions in the table below.
3. Enter the WhatsApp E.164 number or numeric Messenger Page ID. Enter the tenant API key and endpoint signing secret returned by YCloud. Save and use Check balance to test account access. A saved channel does not prove that the number is connected. Verify seller ownership and API permissions before onboarding. Rotate keys with Update keys.
4. In AI agent, set approved answers, instructions and knowledge. Upload text or Markdown, with blank lines between topics. For Omixelo, append the reviewed root company profile explicitly. Enable automatic replies and save. Each business starts paused with empty knowledge. Keep personal records and secrets out of this field.
5. Test using an authorized test sender. Confirm that the channel's last event time changes and inspect the inbox and provider delivery receipts. Never configure both Studio and Desk to answer the same number simultaneously.
6. Take over pauses future automation for the selected conversation. The owner can reply within the 24-hour window. Release takeover allows subsequent messages to use AI. A send already dispatched cannot be recalled. External mobile replies do not automatically pause the bot.

| Channel | Events | Outgoing |
|---|---|---|
| WhatsApp | whatsapp.inbound_message.received, whatsapp.message.updated | YCloud messages endpoint. Text and contextual buttons. |
| Messenger | messenger.inbound_message.received, messenger.message.updated | YCloud sendDirectly. Text only. |

## Processing and limits

- The webhook validates a recent signature against the exact raw body and checks the destination. A transaction stores the message before acknowledgement. Deduplication uses business, conversation and inbound message ID. The worker leases the next eligible job in conversation order. An interrupted model job can be reclaimed after 100 seconds up to three attempts. A send with an uncertain result becomes **unknown** for manual reconciliation. Check YCloud before ever resending. A submission receipt alone does not prove delivery.
- Search ranks paragraphs by matching words in the customer's query and recent history, with a 4,000 character context cap and a combined 12,000 character instruction cap. It uses neither external embeddings nor a cross-business search. Up to six submitted exchanges from the previous 30 minutes provide short-term context. Signed-in owners can see the latest 200 conversations and last 100 entries per thread. Attachments are represented by their type or caption.
- One credit is reserved before generation. An accepted model answer consumes one credit even if delivery fails. A failed generation or local backup releases the reservation. Exhaustion holds new automated responses for the owner. Allowances refresh by UTC calendar month. Extra credits expire at month-end. The plan label is administrative. Lowering the allowance below usage can show a negative remainder and pauses new generation.
- The companion **WhResponse** branch `feature/whatsapp-usage` returns actual Gemini token metadata through the existing authenticated bridge. Old bridge versions still work, but missing reports are flagged. A model retry can report extra usage. Failed upstream requests and interruptions might not report tokens. This is operational metering, not an invoice. YCloud balance is per connected account and independent of AI credits.
- Before paid rollout verify provider/partner terms, privacy and retention policies, automated deletion and recovery, independent security review, monitoring and load capacity. Login throttling is per process. There is no automated payment collection, password recovery, voice routing or media analysis in this entry point. Set retention and backups before storing real conversations.

For Supabase shared pooler TLS, append `?sslmode=verify-full&sslrootcert=platform/supabase-ca.crt` to the connection string when starting from the repository root. The bundled [public Supabase CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) expires in April 2031. Check the provider certificate before rotation.
