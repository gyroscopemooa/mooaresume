begin;
alter table public.external_customer_submissions
  add column reported_purchase_name text check (char_length(reported_purchase_name) <= 200),
  add column reported_paid_amount_krw integer check (reported_paid_amount_krw between 0 and 100000000);

create or replace view public.external_customer_submission_index with (security_invoker = true) as
select s.id, s.sales_channel, s.order_number, s.buyer_name, s.applicant_name, s.email, s.revision_type, s.product, s.attachments, s.created_at,
  case
    when s.status not in ('queued','running','review','failed','sent') then s.status
    when r.status = 'COMPLETED' then case when o.email_status = 'SENT' then 'sent' else 'review' end
    when r.status = 'RUNNING' then 'running'
    when r.status = 'FAILED' then 'failed'
    else s.status
  end as status,
  s.reported_purchase_name, s.reported_paid_amount_krw
from public.external_customer_submissions s
left join public.external_analysis_orders o on o.id = s.id
left join public.analysis_runs r on r.id = o.analysis_run_id;
revoke all on public.external_customer_submission_index from public, anon, authenticated;
grant select on public.external_customer_submission_index to service_role;
commit;
