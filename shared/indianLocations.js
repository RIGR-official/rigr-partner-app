// Common India-wide location vocabulary used by the deterministic chat guard.
// Generic locality words are included because a complete locality database is
// too large and changes regularly.
export const INDIAN_LOCATION_TERMS = [
  'andhra pradesh', 'arunachal pradesh', 'assam', 'bihar', 'chhattisgarh', 'goa', 'gujarat',
  'haryana', 'himachal pradesh', 'jharkhand', 'karnataka', 'kerala', 'madhya pradesh',
  'maharashtra', 'manipur', 'meghalaya', 'mizoram', 'nagaland', 'odisha', 'orissa',
  'punjab', 'rajasthan', 'sikkim', 'tamil nadu', 'telangana', 'tripura', 'uttar pradesh',
  'uttarakhand', 'west bengal', 'andaman and nicobar', 'chandigarh', 'dadra and nagar haveli',
  'daman and diu', 'delhi', 'dilli', 'ncr', 'delhi ncr', 'jammu and kashmir', 'ladakh', 'lakshadweep', 'puducherry',
  'pondicherry',
  'amaravati', 'itanagar', 'dispur', 'patna', 'raipur', 'panaji', 'gandhinagar', 'shimla',
  'ranchi', 'bengaluru', 'bangalore', 'thiruvananthapuram', 'bhopal', 'mumbai', 'imphal',
  'shillong', 'aizawl', 'kohima', 'bhubaneswar', 'jaipur', 'gangtok', 'chennai', 'hyderabad',
  'agartala', 'lucknow', 'dehradun', 'kolkata', 'port blair', 'srinagar', 'leh', 'kavaratti',
  'agra', 'ajmer', 'aligarh', 'amritsar', 'asansol', 'bareilly', 'bhilai', 'bikaner',
  'bokaro', 'burhanpur', 'dhanbad', 'durgapur', 'erode', 'firozabad', 'gaya', 'gorakhpur',
  'gurugram', 'gurgaon', 'noida', 'ghaziabad', 'faridabad', 'guwahati', 'gwalior', 'hisar', 'hubballi', 'indore', 'jabalpur', 'jalandhar', 'jalgaon',
  'jammu', 'jamnagar', 'jamshedpur', 'jhansi', 'jodhpur', 'kakinada', 'kanpur', 'kochi',
  'kolhapur', 'kota', 'kozhikode', 'kurnool', 'ludhiana', 'madurai', 'mangaluru', 'meerut',
  'moradabad', 'mysuru', 'nashik', 'navi mumbai', 'nellore', 'patiala', 'prayagraj',
  'rajahmundry', 'rajkot', 'rourkela', 'saharanpur', 'salem', 'sangli', 'siliguri',
  'surat', 'thane', 'tiruchirappalli', 'tirunelveli', 'tiruppur', 'udaipur', 'ujjain',
  'vadodara', 'varanasi', 'vellore', 'vijayawada', 'visakhapatnam', 'warangal',
  'state', 'capital', 'location', 'address', 'area', 'locality', 'local area', 'locality area', 'place',
  'near me', 'mere paas', 'yahan', 'wahan', 'idhar', 'udhar', 'pata', 'thikana',
  'village', 'gaon', 'mohalla', 'basti', 'colony', 'society', 'sector', 'sector no', 'street', 'road',
  'gali', 'chowk', 'bazaar', 'market', 'mandir', 'temple', 'mosque', 'masjid', 'church',
  'school', 'hospital', 'mall', 'station', 'petrol pump', 'near', 'nearby', 'beside',
  'behind', 'opposite', 'in front of', 'front of', 'next to', 'close to', 'across from',
  'left of', 'right of', 'where are you from', 'where do you live', 'kaha se ho', 'kahan se ho',
  'kaha se aaye ho', 'kahan se aaye ho', 'paas', 'samne', 'saamne', 'bagal', 'bagal me', 'bagal mein', 'bagal mai',
  'peeche', 'piche', 'pichhe',
];

const escapeTerm = (term) => term
  .replace(/[.*+?^()|[\]\\]/g, '\\$&')
  .replaceAll('$', '\\$&')
  .replace(/\s+/g, '\\s+');

const locationPatternText = '(?:^|[^\\p{L}\\p{N}])(?:' +
  INDIAN_LOCATION_TERMS.map(escapeTerm).join('|') +
  ')(?:$|[^\\p{L}\\p{N}])';
export const INDIAN_LOCATION_PATTERN = new RegExp(locationPatternText, 'iu');
