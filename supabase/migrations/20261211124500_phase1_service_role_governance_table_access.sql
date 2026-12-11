-- Service-role server routes require table privileges; browser roles remain fully denied.
grant select, insert, update, delete on public.user_roles to service_role;
grant select, insert, update, delete on public.seller_verifications to service_role;
grant select, insert, update, delete on public.admin_audit_logs to service_role;
revoke all on public.user_roles from public, anon, authenticated;
revoke all on public.seller_verifications from public, anon, authenticated;
revoke all on public.admin_audit_logs from public, anon, authenticated;