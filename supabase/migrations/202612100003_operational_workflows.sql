create or replace function public.create_shift_positions()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.shift_positions (agency_id, booking_id, position_number)
  select new.agency_id, new.id, n from generate_series(1, new.workers_required) as n;
  return new;
end;
$$;
revoke all on function public.create_shift_positions() from public;

create trigger bookings_create_positions after insert on public.bookings
for each row execute function public.create_shift_positions();

create or replace function public.seed_demo_agency()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target_agency bigint; kitchen_porter_id bigint; chef_id bigint;
  hoxton_id bigint; searcys_id bigint; hoxton_venue_id bigint; searcys_venue_id bigint;
  maya_id bigint; lucas_id bigint;
begin
  select m.agency_id into target_agency from public.agency_memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('owner','admin')
  order by m.id limit 1;
  if target_agency is null then raise exception 'An active agency owner or admin membership is required'; end if;

  insert into public.job_roles (agency_id,name,description) values (target_agency,'Kitchen Porter','Back-of-house kitchen support')
  on conflict (agency_id,name) do update set active=true returning id into kitchen_porter_id;
  insert into public.job_roles (agency_id,name,description) values (target_agency,'Chef de Partie','Experienced section chef')
  on conflict (agency_id,name) do update set active=true returning id into chef_id;

  insert into public.clients (agency_id,company_name,main_contact_name,email,phone)
  values (target_agency,'The Hoxton','Amelia Hart','operations@thehoxton.example','+44 20 7946 0101')
  on conflict (agency_id,company_name) do update set status='active' returning id into hoxton_id;
  insert into public.clients (agency_id,company_name,main_contact_name,email,phone)
  values (target_agency,'Searcys','Jamie Cole','events@searcys.example','+44 20 7946 0102')
  on conflict (agency_id,company_name) do update set status='active' returning id into searcys_id;

  insert into public.venues (agency_id,client_id,name,address,uniform_requirements,reporting_point)
  values (target_agency,hoxton_id,'Southwark Kitchen','{"line1":"32–40 Blackfriars Road","city":"London","postcode":"SE1 8NY"}','Black uniform and safety shoes','Loading bay supervisor')
  on conflict (client_id,name) do update set uniform_requirements=excluded.uniform_requirements returning id into hoxton_venue_id;
  insert into public.venues (agency_id,client_id,name,address,uniform_requirements,reporting_point)
  values (target_agency,searcys_id,'The Gherkin','{"line1":"30 St Mary Axe","city":"London","postcode":"EC3A 8BF"}','Black shirt, trousers and safety shoes','Staff entrance')
  on conflict (client_id,name) do update set uniform_requirements=excluded.uniform_requirements returning id into searcys_venue_id;

  insert into public.workers (agency_id,employee_number,status,preferred_locations,max_travel_miles,right_to_work_status,reliability_score)
  values (target_agency,'SP-1001','active',array['Central London','Southwark'],8,'verified',98)
  on conflict (agency_id,employee_number) do update set status='active' returning id into maya_id;
  insert into public.workers (agency_id,employee_number,status,preferred_locations,max_travel_miles,right_to_work_status,reliability_score)
  values (target_agency,'SP-1002','active',array['Central London','City of London'],10,'verified',95)
  on conflict (agency_id,employee_number) do update set status='active' returning id into lucas_id;

  insert into public.worker_roles (agency_id,worker_id,job_role_id,pay_rate) values
    (target_agency,maya_id,kitchen_porter_id,12.75),(target_agency,lucas_id,kitchen_porter_id,12.50),(target_agency,lucas_id,chef_id,16.50)
  on conflict (worker_id,job_role_id) do update set pay_rate=excluded.pay_rate;

  insert into public.charge_rates (agency_id,client_id,venue_id,job_role_id,hourly_rate)
  select target_agency,hoxton_id,hoxton_venue_id,kitchen_porter_id,18.50
  where not exists (select 1 from public.charge_rates r where r.agency_id=target_agency and r.client_id=hoxton_id and r.venue_id=hoxton_venue_id and r.job_role_id=kitchen_porter_id);
  return jsonb_build_object('agency_id',target_agency,'seeded',true);
end;
$$;
revoke all on function public.seed_demo_agency() from public;
grant execute on function public.seed_demo_agency() to authenticated;
