-- Restore owner rights for the trigger that opens shift positions for a new booking.
-- Since 202612151004 removed shift_positions_staff_all, the invoker trigger cannot insert.
alter function public.create_shift_positions() security definer;
alter function public.create_shift_positions() set search_path = '';
revoke all on function public.create_shift_positions() from public, anon, authenticated;
