export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
// With no Supabase keys the app runs in DEMO MODE: data lives in the browser only.
export const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
export const FN = '/.netlify/functions';
export const RIGR_WHATSAPP = '919266767700';
export const EQUIPMENT_TYPES = [
  'Excavator', 'Backhoe loader (JCB)', 'Crane', 'Mobile crane', 'Tower crane', 'Forklift', 'Boom lift',
  'Scissor lift', 'Motor grader', 'Road roller', 'Bulldozer', 'Wheel loader', 'Skid steer loader',
  'Horizontal directional drill (HDD)', 'Concrete pump', 'Transit mixer', 'Dumper / tipper', 'Generator',
  'Compressor', 'Passenger hoist', 'Other',
];
export const CITIES = ['Delhi', 'Gurugram', 'Noida', 'Ghaziabad', 'Faridabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Mumbai', 'Pune', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad', 'Other'];
