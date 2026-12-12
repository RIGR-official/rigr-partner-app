export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
// With no Supabase keys the app runs in DEMO MODE: data lives in the browser only.
export const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;
export const FN = '/api';
export const RIGR_WHATSAPP = '919266767700';
export const EQUIPMENT_TYPES = [
  'Excavator', 'Backhoe loader (JCB)', 'Crane', 'Mobile crane', 'Tower crane', 'Forklift', 'Boom lift',
  'Scissor lift', 'Motor grader', 'Road roller', 'Bulldozer', 'Wheel loader', 'Skid steer loader',
  'Horizontal directional drill (HDD)', 'Concrete pump', 'Transit mixer', 'Dumper / tipper', 'Generator',
  'Compressor', 'Passenger hoist', 'Other',
];
export const CITIES = ['Delhi', 'Gurugram', 'Noida', 'Ghaziabad', 'Faridabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Mumbai', 'Pune', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad', 'Other'];
export const INDIAN_CITIES = [...new Set([
  ...CITIES,
  'Agra', 'Ajmer', 'Aligarh', 'Amravati', 'Amritsar', 'Asansol', 'Aurangabad', 'Bareilly',
  'Belagavi', 'Bhilai', 'Bhiwandi', 'Bhopal', 'Bhubaneswar', 'Bikaner', 'Bilaspur', 'Bokaro',
  'Burhanpur', 'Dhanbad', 'Dehradun', 'Durgapur', 'Erode', 'Firozabad', 'Gandhinagar',
  'Gaya', 'Gorakhpur', 'Guntur', 'Guwahati', 'Gwalior', 'Hisar', 'Hubballi', 'Imphal',
  'Indore', 'Jabalpur', 'Jalandhar', 'Jalgaon', 'Jammu', 'Jamnagar', 'Jamshedpur', 'Jhansi',
  'Jodhpur', 'Kakinada', 'Kalyan-Dombivli', 'Kanpur', 'Kochi', 'Kolhapur', 'Kota', 'Kozhikode',
  'Kurnool', 'Ludhiana', 'Madurai', 'Mangaluru', 'Meerut', 'Moradabad', 'Mysuru', 'Nashik',
  'Navi Mumbai', 'Nellore', 'Patiala', 'Patna', 'Prayagraj', 'Raipur', 'Rajahmundry', 'Rajkot',
  'Ranchi', 'Rourkela', 'Saharanpur', 'Salem', 'Sangli', 'Siliguri', 'Srinagar', 'Surat',
  'Thane', 'Thiruvananthapuram', 'Tiruchirappalli', 'Tirunelveli', 'Tiruppur', 'Udaipur',
  'Ujjain', 'Vadodara', 'Varanasi', 'Vasai-Virar', 'Vellore', 'Vijayawada', 'Visakhapatnam',
  'Warangal', 'Other',
].filter(Boolean))].sort();
export const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Puducherry',
].sort();
