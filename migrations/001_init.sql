create table if not exists tracker_docs (
  id text primary key,
  revision integer not null default 1,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by_sub text,
  updated_by_name text
);

create table if not exists audit_events (
  id bigserial primary key,
  doc_id text not null,
  at timestamptz not null default now(),
  actor_sub text,
  actor_name text,
  action text not null,
  detail jsonb
);

create index if not exists audit_events_doc_at on audit_events (doc_id, at desc);

insert into tracker_docs (id, revision, payload, updated_by_name)
values (
  'roster',
  1,
  '{"version":1,"trainers":[],"settings":{"targetWeeks":3,"ceilingWeeks":4,"stallWeeks":2,"stallRedWeeks":4,"overloadAt":4},"people":[]}'::jsonb,
  'Kitchen Crew Tracker'
)
on conflict (id) do nothing;

insert into tracker_docs (id, revision, payload, updated_by_name)
values (
  'roster-preview',
  1,
  '{"version":1,"trainers":[],"settings":{"targetWeeks":3,"ceilingWeeks":4,"stallWeeks":2,"stallRedWeeks":4,"overloadAt":4},"people":[]}'::jsonb,
  'Kitchen Crew Tracker'
)
on conflict (id) do nothing;
