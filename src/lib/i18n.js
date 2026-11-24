// Screens are written in English; this table gives the Hindi. The English text itself is the key.
// The Hindi wording is a first draft and needs a native-speaker review before launch.
import { useSyncExternalStore } from 'react';

const HI = {
  'Equipment': 'मशीनें', 'Community': 'समुदाय', 'Orders': 'ऑर्डर', 'Parking': 'पार्किंग',
  'List Equipment': 'मशीन जोड़ें', 'Order History': 'ऑर्डर इतिहास', 'Free Parking': 'मुफ़्त पार्किंग',
  'Add machine': 'मशीन जोड़ें', 'Available': 'उपलब्ध', 'Not available': 'उपलब्ध नहीं',
  'Request technician (Free)': 'तकनीशियन बुलाएँ (मुफ़्त)', 'Request operator': 'ऑपरेटर बुलाएँ',
  'Join': 'जुड़ें', 'Join with your mobile number': 'अपने मोबाइल नंबर से जुड़ें', 'Log in': 'लॉग इन',
  'Mobile number': 'मोबाइल नंबर', 'Send code': 'कोड भेजें', 'Verify': 'जाँचें', 'Continue': 'आगे बढ़ें',
  'Business name': 'व्यवसाय का नाम', 'Email (optional)': 'ईमेल (वैकल्पिक)', 'Submit': 'जमा करें',
  'Save': 'सहेजें', 'Cancel': 'रद्द करें', 'Back': 'वापस', 'Send': 'भेजें', 'Reply': 'जवाब दें',
  'Monthly rate (₹)': 'मासिक किराया (₹)', 'Diesel, driver stay and transportation are excluded; RIGR shows these directly.': 'डीज़ल, ड्राइवर का रहना और ढुलाई शामिल नहीं हैं; RIGR इन्हें सीधे दिखाता है।',
  'Photos': 'फ़ोटो', 'Proof of ownership': 'मालिकाना हक़ का सबूत', 'Year': 'वर्ष', 'City': 'शहर',
  'Download advice': 'पेमेंट एडवाइस डाउनलोड करें', 'Payment advice': 'पेमेंट एडवाइस',
  'Add to home screen': 'होम स्क्रीन पर जोड़ें', 'Add': 'जोड़ें', 'Not now': 'अभी नहीं', 'Already added': 'पहले से जोड़ा है',
  'Privacy policy': 'गोपनीयता नीति', 'Usage terms': 'उपयोग की शर्तें', 'Language': 'भाषा',
  'Notifications': 'सूचनाएँ', 'Log out': 'लॉग आउट', 'Pending review': 'समीक्षा जारी है',
  'Start a thread': 'नया थ्रेड शुरू करें', 'Title': 'शीर्षक', 'Write a message': 'संदेश लिखें',
  'Speak': 'बोलकर लिखें', 'Listening...': 'सुन रहा है...', 'This fixed it': 'इससे हल हुआ',
  'Request made': 'अनुरोध भेजा गया', 'Operator provided': 'ऑपरेटर उपलब्ध कराया गया',
};

let lang = 'en';
try { lang = localStorage.getItem('rigr_lang') || 'en'; } catch { /* ignore */ }
const subs = new Set();
export function setLang(l) { lang = l; try { localStorage.setItem('rigr_lang', l); } catch { /* ignore */ } subs.forEach((f) => f()); }
export const getLang = () => lang;
export function t(en) { return lang === 'hi' ? HI[en] || en : en; }
export function useLang() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => lang);
}
