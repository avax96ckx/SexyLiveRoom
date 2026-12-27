-- Restrict private SECURITY DEFINER functions to authenticated callers only.
revoke all on function private.register_my_device(text,text,text,text,text) from public,anon;
revoke all on function private.list_my_devices() from public,anon;
revoke all on function private.remove_my_device(text) from public,anon;
revoke all on function private.set_my_device_blocked(text,boolean) from public,anon;
revoke all on function private.check_my_device_session() from public,anon;
grant execute on function private.register_my_device(text,text,text,text,text) to authenticated;
grant execute on function private.list_my_devices() to authenticated;
grant execute on function private.remove_my_device(text) to authenticated;
grant execute on function private.set_my_device_blocked(text,boolean) to authenticated;
grant execute on function private.check_my_device_session() to authenticated;
