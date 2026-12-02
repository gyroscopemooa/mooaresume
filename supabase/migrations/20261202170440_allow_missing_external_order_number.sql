begin;
alter table public.external_customer_submissions drop constraint external_customer_submissions_sales_channel_order_number_key;
create unique index external_customer_submissions_order_number_unique
  on public.external_customer_submissions (sales_channel, order_number) where order_number <> '';
alter table public.external_customer_submissions add constraint external_customer_submissions_verified_order_number
  check (order_number <> '' or status in ('uploading', 'pending', 'cancelled', 'deleting'));
commit;
