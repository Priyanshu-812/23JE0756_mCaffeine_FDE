begin;
alter table po_app.purchase_orders add column draft_fields jsonb not null default '{}';
alter table po_app.action_history add column actor_email text;

grant select, insert, update on po_app.purchase_orders to pep_api;
grant select, insert, delete on po_app.line_items to pep_api;
grant select, insert on po_app.action_history to pep_api;
grant usage on sequence po_app.action_history_id_seq to pep_api;

create policy api_purchase_orders on po_app.purchase_orders
  to pep_api using (true) with check (true);
create policy api_line_items on po_app.line_items
  to pep_api using (true) with check (true);
create policy api_read_history on po_app.action_history
  for select to pep_api using (true);
create policy api_append_history on po_app.action_history
  for insert to pep_api with check (true);
commit;
