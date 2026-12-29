CREATE SCHEMA IF NOT EXISTS desk;
REVOKE ALL ON SCHEMA desk FROM PUBLIC;

CREATE TABLE IF NOT EXISTS desk.business (
 id uuid PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT true,
 plan text NOT NULL, allowance int NOT NULL CHECK (allowance>=0),
 config jsonb NOT NULL, knowledge text NOT NULL DEFAULT '',
 created timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS desk.member (
 login text PRIMARY KEY, hash text NOT NULL,
 business uuid REFERENCES desk.business, admin boolean NOT NULL DEFAULT false,
 CHECK (admin = (business IS NULL))
);
CREATE TABLE IF NOT EXISTS desk.session (
 digest text PRIMARY KEY, login text REFERENCES desk.member NOT NULL,
 expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS desk.channel (
 id uuid PRIMARY KEY, business uuid REFERENCES desk.business NOT NULL,
 kind text CHECK(kind IN ('whatsapp','messenger')) NOT NULL,
 address text NOT NULL, credentials text NOT NULL, enabled boolean DEFAULT true,
 last_seen timestamptz, UNIQUE(kind,address), UNIQUE(business,id)
);
CREATE TABLE IF NOT EXISTS desk.thread (
 id uuid PRIMARY KEY, business uuid NOT NULL, channel uuid NOT NULL,
 customer text NOT NULL, manual boolean NOT NULL DEFAULT false,
 last_in timestamptz NOT NULL, UNIQUE(channel,customer), UNIQUE(business,id),
 FOREIGN KEY (business,channel) REFERENCES desk.channel(business,id)
);
-- Inbound messages double as durable jobs. Manual replies use the same outbox.
CREATE TABLE IF NOT EXISTS desk.job (
 id serial PRIMARY KEY, business uuid NOT NULL, thread uuid NOT NULL,
 event text NOT NULL, inbound jsonb, content text, reply jsonb,
 state text NOT NULL, source text, reason text, provider text, delivery text,
 lease uuid, due timestamptz DEFAULT now(), attempts int DEFAULT 0,
 created timestamptz DEFAULT now(), sent_at timestamptz,
 FOREIGN KEY (business,thread) REFERENCES desk.thread(business,id),
 UNIQUE(business,thread,event), UNIQUE(business,id)
);
CREATE INDEX IF NOT EXISTS pending ON desk.job(state,due,id);
CREATE INDEX IF NOT EXISTS history ON desk.job(thread,id);
CREATE INDEX IF NOT EXISTS receipt ON desk.job(business,provider);
CREATE TABLE IF NOT EXISTS desk.credit (
 business uuid REFERENCES desk.business NOT NULL, month text NOT NULL,
 amount int NOT NULL, job int, reason text NOT NULL, created timestamptz DEFAULT now(),
 UNIQUE(business,job), FOREIGN KEY(business,job) REFERENCES desk.job(business,id)
);
CREATE TABLE IF NOT EXISTS desk.usage (
 business uuid NOT NULL, job int NOT NULL, input int, output int, total int,
 created timestamptz DEFAULT now(), FOREIGN KEY(business,job) REFERENCES desk.job(business,id)
);
