// Voice to text using the phone browser's built-in speech recognition. Audio is never stored or sent to RIGR.
export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function startVoice({ lang = 'hi-IN', onText, onEnd, onError }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { onError?.('unsupported'); return () => {}; }
  const r = new SR();
  r.lang = lang;           // hi-IN also understands Hinglish and Indian English reasonably well
  r.interimResults = true;
  r.continuous = false;
  r.onresult = (e) => {
    let text = '';
    for (let i = e.resultIndex; i < e.results.length; i++) text += e.results[i][0].transcript;
    onText?.(text.trim(), e.results[e.results.length - 1].isFinal);
  };
  r.onerror = (e) => onError?.(e.error);
  r.onend = () => onEnd?.();
  try { r.start(); } catch { onError?.('busy'); }
  return () => { try { r.stop(); } catch { /* ignore */ } };
}
