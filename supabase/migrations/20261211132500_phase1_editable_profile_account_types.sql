alter table public.profiles
  add column if not exists county text,
  add column if not exists account_type text not null default 'trader'
    check (account_type in ('farmer','buyer','seller','trader','transporter'));

-- Import only self-declared signup information into editable profile fields.
update public.profiles p
set county = nullif(pg_catalog.btrim(u.raw_user_meta_data->>'county'),''),
    account_type = case
      when lower(coalesce(u.raw_user_meta_data->>'account_role',u.raw_user_meta_data->>'role','')) in ('farmer','buyer','seller','trader','transporter')
      then lower(coalesce(u.raw_user_meta_data->>'account_role',u.raw_user_meta_data->>'role'))
      else p.account_type
    end
from auth.users u
where u.id=p.id;

grant insert(id,phone,name,county,account_type) on public.profiles to authenticated;
grant update(phone,name,county,account_type) on public.profiles to authenticated;
revoke update(role,is_admin,balance) on public.profiles from authenticated;