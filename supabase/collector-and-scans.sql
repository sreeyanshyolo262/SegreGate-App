-- SegreGate: photo scans and the collector app.
-- Run this AFTER schema.sql, in: Supabase dashboard -> SQL Editor -> New query -> Run.
-- It only adds tables, so running it twice is safe and it never touches existing data.

-- Every photo a resident scans, and the correction when the answer was wrong.
-- This is the feedback loop: corrections are what the next model is retrained on.
create table if not exists scans (
  id bigint generated always as identity primary key,
  society text not null default 'ajmera-infinity',
  item text not null default '',                 -- what the item was called in the answer
  predicted text,                                -- category id from the on-device model
  confidence real,                               -- that model's top probability
  bin text not null check (bin in ('wet', 'dry', 'reject', 'hazardous')),
  source text not null check (source in ('device', 'vision')),
  corrected_to text,                             -- the bin the resident said was right instead
  block text,
  flat text,
  created_at timestamptz not null default now()
);
create index if not exists scans_society_created on scans (society, created_at desc);
create index if not exists scans_corrections on scans (society, corrected_to) where corrected_to is not null;

-- Collectors sign in with a short code the admin gives them. No password: they
-- are on a shared society phone, and the code can be rotated from the dashboard.
create table if not exists collectors (
  id text primary key,
  society text not null default 'ajmera-infinity',
  name text not null,
  code text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  unique (society, code)
);

-- One row per bin the collector rates on their round.
-- photo holds a small JPEG data URL and only for minor/major ratings, where the
-- committee needs evidence. Move it to Supabase Storage if volume grows.
create table if not exists bin_checks (
  id bigint generated always as identity primary key,
  society text not null default 'ajmera-infinity',
  bin_id text not null,                          -- bin-<block>-<stream>
  block text not null,
  stream text not null check (stream in ('wet', 'dry', 'reject')),
  collector_id text not null,
  rating text not null check (rating in ('clean', 'minor', 'major')),
  note text not null default '',
  photo text,
  created_at timestamptz not null default now()
);
create index if not exists bin_checks_society_created on bin_checks (society, created_at desc);
create index if not exists bin_checks_block on bin_checks (society, block, created_at desc);

-- Weight logged per block and stream at handover.
create table if not exists bin_weights (
  id bigint generated always as identity primary key,
  society text not null default 'ajmera-infinity',
  block text not null,
  stream text not null check (stream in ('wet', 'dry', 'reject')),
  kg numeric(6, 2) not null check (kg >= 0 and kg <= 999),
  collector_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists bin_weights_society_created on bin_weights (society, created_at desc);

-- Row level security on with no policies: only the API server (service key) can
-- read or write these. Nothing is reachable from a browser directly.
alter table scans enable row level security;
alter table collectors enable row level security;
alter table bin_checks enable row level security;
alter table bin_weights enable row level security;
