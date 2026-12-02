begin;

create table public.external_customer_submissions (
  id uuid primary key,
  sales_channel text not null,
  order_number text not null,
  buyer_name text not null,
  applicant_name text not null,
  email text not null,
  revision_type text not null check (revision_type in ('BUILD', 'POLISH')),
  target_length integer check (target_length between 100 and 3000),
  cover_letter text not null default '',
  posting_url text not null default '',
  notes text not null default '',
  admin_note text not null default '',
  product text check (product in ('QUICK', 'PRO', 'FINAL')),
  direction text not null default 'balanced' check (direction in ('balanced','conviction','safe','strength','concise')),
  status text not null default 'uploading' check (status in ('uploading','pending','verified','queued','running','review','sent','cancelled','failed','deleting')),
  attachments jsonb not null default '[]',
  consent_version text not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  start_claimed_at timestamptz,
  reviewed_at timestamptz,
  reviewed_answers jsonb,
  mail_history jsonb not null default '[]',
  unique (sales_channel, order_number)
);
create index external_customer_submissions_status_date on public.external_customer_submissions(status,created_at);
alter table public.external_customer_submissions enable row level security;
revoke all on public.external_customer_submissions from public, anon, authenticated;
grant select, insert, update, delete on public.external_customer_submissions to service_role;

create table public.external_submission_rate_buckets (
  bucket_key text not null,
  hour_start timestamptz not null,
  attempts integer not null,
  primary key (hour_start, bucket_key)
);
alter table public.external_submission_rate_buckets enable row level security;
revoke all on public.external_submission_rate_buckets from public, anon, authenticated;
grant select, insert, update, delete on public.external_submission_rate_buckets to service_role;

create function public.reserve_external_submission(p_key text, p_limit integer)
returns boolean language sql security invoker set search_path = '' as $$
  insert into public.external_submission_rate_buckets(bucket_key, hour_start, attempts)
    values(p_key, date_trunc('hour', now()), 1)
  on conflict (hour_start, bucket_key) do update
    set attempts = least(external_submission_rate_buckets.attempts + 1, p_limit + 1)
  returning attempts <= p_limit;
$$;
revoke all on function public.reserve_external_submission(text, integer) from public, anon, authenticated;
grant execute on function public.reserve_external_submission(text, integer) to service_role;

insert into storage.buckets(id, name, public, file_size_limit)
values ('external-submission-files','external-submission-files',false,52428800);

alter table public.external_analysis_orders add column submission_review_required boolean not null default false;
create function public.link_external_submission_review()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.external_customer_submissions where id = new.id) then
    if not exists (select 1 from public.external_customer_submissions where id = new.id and status = 'queued') then
      raise exception 'EXTERNAL_SUBMISSION_NOT_VERIFIED';
    end if;
    new.submission_review_required := true;
    new.auto_email := false;
    new.email_status := 'SKIPPED';
  end if;
  return new;
end;
$$;
create trigger link_external_submission_review before insert on public.external_analysis_orders
for each row execute function public.link_external_submission_review();

-- A minimal log of verified external transactions survives erasure of their
-- operational material. The payment itself remains in the sales channel.
create table public.external_submission_transaction_records (
  sales_channel text not null,
  order_number text not null,
  verified_at timestamptz not null default now(),
  primary key (sales_channel, order_number)
);
alter table public.external_submission_transaction_records enable row level security;
create index external_submission_transactions_verified_at on public.external_submission_transaction_records(verified_at);
revoke all on public.external_submission_transaction_records from public, anon, authenticated;
grant select, insert, delete on public.external_submission_transaction_records to service_role;

create function public.append_external_submission_mail(p_id uuid, p_entry jsonb)
returns void language sql security invoker set search_path = '' as $$
  update public.external_customer_submissions set mail_history = mail_history || jsonb_build_array(p_entry)
  where id = p_id;
$$;
revoke all on function public.append_external_submission_mail(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.append_external_submission_mail(uuid, jsonb) to service_role;

-- Only deletes the isolated owner for this specific intake. Transaction
-- identifiers stay in the separate transaction record.
create function public.purge_external_submission(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  if not exists (select 1 from public.external_customer_submissions where id = p_id and status = 'deleting' for update)
    then raise exception 'SUBMISSION_NOT_DELETING'; end if;
  select id into owner_id from auth.users where raw_app_meta_data->>'mooa_external_order' = p_id::text;
  if owner_id is not null then
    if exists (select 1 from public.analysis_runs where owner_user_id = owner_id and status in ('PENDING', 'RUNNING')) then
      raise exception 'SUBMISSION_ANALYSIS_ACTIVE';
    end if;
    perform public.delete_account_preserving_billing(owner_id);
  end if;
  delete from public.external_customer_submissions where id = p_id;
end;
$$;
revoke all on function public.purge_external_submission(uuid) from public, anon, authenticated;
grant execute on function public.purge_external_submission(uuid) to service_role;

create function public.verify_external_customer_submission(p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  submitted public.external_customer_submissions;
begin
  update public.external_customer_submissions set status = 'verified' where id = p_id and status = 'pending' returning * into submitted;
  if not found then raise exception 'EXTERNAL_SUBMISSION_NOT_PENDING'; end if;
  insert into public.external_submission_transaction_records(sales_channel, order_number)
  values (submitted.sales_channel, submitted.order_number);
end;
$$;
revoke all on function public.verify_external_customer_submission(uuid) from public, anon, authenticated;
grant execute on function public.verify_external_customer_submission(uuid) to service_role;

create view public.external_customer_submission_index with (security_invoker = true) as
select s.id, s.sales_channel, s.order_number, s.buyer_name, s.applicant_name, s.email, s.revision_type, s.product, s.attachments, s.created_at,
  case
    when s.status not in ('queued','running','review','failed','sent') then s.status
    when r.status = 'COMPLETED' then case when o.email_status = 'SENT' then 'sent' else 'review' end
    when r.status = 'RUNNING' then 'running'
    when r.status = 'FAILED' then 'failed'
    else s.status
  end as status
from public.external_customer_submissions s
left join public.external_analysis_orders o on o.id = s.id
left join public.analysis_runs r on r.id = o.analysis_run_id;
revoke all on public.external_customer_submission_index from public, anon, authenticated;
grant select on public.external_customer_submission_index to service_role;

create function public.external_submission_storage_bytes()
returns bigint language sql security invoker set search_path = '' as $$
  select coalesce(sum((file->>'bytes')::bigint),0)::bigint
  from public.external_customer_submissions s
  cross join lateral jsonb_array_elements(s.attachments) as file
  where s.status <> 'uploading';
$$;
revoke all on function public.external_submission_storage_bytes() from public, anon, authenticated;
grant execute on function public.external_submission_storage_bytes() to service_role;

create table public.external_submission_settings (
  id boolean primary key default true check (id),
  show_direct_link boolean not null default false
);
alter table public.external_submission_settings enable row level security;
revoke all on public.external_submission_settings from public, anon, authenticated;
grant select, update on public.external_submission_settings to service_role;
insert into public.external_submission_settings default values;

create function public.update_external_submission_contact(p_id uuid, p_email text, p_admin_note text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.external_analysis_orders
  set customer_email = p_email,
    link_version = case when customer_email is distinct from p_email then gen_random_uuid() else link_version end
  where id = p_id and submission_review_required and email_status <> 'SENDING' and revoked_at is null;
  if not found then raise exception 'EXTERNAL_SUBMISSION_CONTACT_UNAVAILABLE'; end if;
  update public.external_customer_submissions set email = p_email, admin_note = p_admin_note
  where id = p_id and status in ('queued', 'running', 'review', 'sent', 'failed');
  if not found then raise exception 'EXTERNAL_SUBMISSION_CONTACT_UNAVAILABLE'; end if;
end;
$$;
revoke all on function public.update_external_submission_contact(uuid, text, text) from public, anon, authenticated;
grant execute on function public.update_external_submission_contact(uuid, text, text) to service_role;

create function public.detach_external_submission_file(p_id uuid, p_kind text)
returns void language sql security invoker set search_path = '' as $$
  update public.external_customer_submissions s
    set attachments = coalesce((select jsonb_agg(file) from jsonb_array_elements(s.attachments) file where file->>'kind' <> p_kind), '[]'::jsonb)
    where id = p_id;
$$;
revoke all on function public.detach_external_submission_file(uuid, text) from public, anon, authenticated;
grant execute on function public.detach_external_submission_file(uuid, text) to service_role;

commit;
