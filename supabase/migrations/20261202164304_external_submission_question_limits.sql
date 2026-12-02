alter table public.external_customer_submissions
  add column question_limits jsonb not null default '{}'::jsonb
  check (jsonb_typeof(question_limits) = 'object');
