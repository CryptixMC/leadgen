-- Today screen + CASL unsubscribe support.
-- unsubscribed_at: set when a lead clicks the unsubscribe link; sending is refused after that.
-- skip_until: "not today" on the Today screen hides a lead from the queue until this time.
alter table public.leads add column if not exists unsubscribed_at timestamptz;
alter table public.leads add column if not exists skip_until timestamptz;

create index if not exists leads_today_queue_idx
  on public.leads (lead_score desc)
  where hidden = false and status = 'cold';
