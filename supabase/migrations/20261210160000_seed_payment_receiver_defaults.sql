-- Initial manual-payment recipient details and selectable sending institutions.
insert into public.app_settings(key,value,updated_at) values
 ('payment_bank_name','NMB Bank',now()),
 ('payment_bank_account','22450004636',now()),
 ('payment_bank_account_name','IVANY LAURENTI RICHARD',now()),
 ('payment_bank_options','NMB,CRDB,NBC,Absa,Stanbic,Equity,Exim,DTB',now()),
 ('payment_mobile_networks','Vodacom M-Pesa,Tigo Pesa,Airtel Money,Halopesa',now()),
 ('business_price_monthly','10000',now()),
 ('blue_tick_price','1000',now())
on conflict(key) do nothing;
