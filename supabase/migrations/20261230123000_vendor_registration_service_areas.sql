alter table public.profiles
  add column service_area_scope text,
  add column service_area_states text[] not null default '{}',
  add constraint profiles_service_area_check check (
    case
      when service_area_scope is null or service_area_scope = 'india'
        then cardinality(service_area_states) = 0
      when service_area_scope = 'states' then
        cardinality(service_area_states) between 1 and 36
        and array_ndims(service_area_states) = 1
        and service_area_states <@ array[
          'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam',
          'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu',
          'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
          'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh',
          'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
          'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
          'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'
        ]::text[]
      else false
    end
  );
