alter function public.create_shift_positions() security invoker;
revoke execute on function public.create_shift_positions() from anon, authenticated;
revoke execute on function public.seed_demo_agency() from anon;
revoke execute on function public.bootstrap_agency(text) from anon;
