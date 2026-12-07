import { useState, useRef, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';

/**
 * Shared Voice-to-Text hook supporting browser SpeechRecognition (hi-IN / Hinglish)
 * and DealClose Android APK native RecognizerIntent bridge.
 */
export function useVoiceInput(onTranscript) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);
  const callbackRef = useRef(onTranscript);

  useEffect(() => {
    callbackRef.current = onTranscript;
  }, [onTranscript]);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop?.();
    } catch (e) {}
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    // 1. Prefer Android Native Voice Dialog inside APK WebView (reliable across all devices)
    if (typeof window !== 'undefined' && window.AndroidBridge?.startVoiceRecognition) {
      setIsListening(true);
      window.__onNativeVoiceResult = (spokenText) => {
        setIsListening(false);
        if (spokenText && callbackRef.current) {
          callbackRef.current(String(spokenText).trim());
        }
      };
      try {
        window.AndroidBridge.startVoiceRecognition();
        return;
      } catch (err) {
        setIsListening(false);
      }
    }

    // 2. Web Speech API fallback (Chrome / Edge / Safari)
    const SpeechRecognition =
      typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      toast.error('Is browser me mic voice typing supported nahi hai. Type karke target daalein.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'hi-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event) => {
        const text = event?.results?.[0]?.[0]?.transcript || '';
        if (text && callbackRef.current) {
          callbackRef.current(text.trim());
        }
      };
      recognition.onerror = (event) => {
        setIsListening(false);
        if (event?.error !== 'aborted') {
          toast.error('Mic sun nahi paaya, dobara try karein ya type karein.');
        }
      };
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      setIsListening(false);
      toast.error('Microphone start nahi ho paaya.');
    }
  }, []);

  useEffect(() => stopListening, [stopListening]);

  return { isListening, startListening, stopListening };
}

export default useVoiceInput;
