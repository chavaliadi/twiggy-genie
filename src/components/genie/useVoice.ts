"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const SPEAKER_KEY = "twiggy_voice_speaker";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
  resultIndex: number;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noopSubscribe = () => () => {};

function useClientFlag(check: () => boolean): boolean {
  return useSyncExternalStore(noopSubscribe, check, () => false);
}

/** Strips markdown formatting and emoji so speechSynthesis reads clean prose. */
export function stripForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function readStoredSpeaker(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SPEAKER_KEY) === "1";
  } catch {
    return false;
  }
}

export function useVoice(options: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
}) {
  const micSupported = useClientFlag(() => getSpeechRecognitionCtor() !== null);
  const ttsSupported = useClientFlag(
    () => typeof window !== "undefined" && "speechSynthesis" in window,
  );

  const [listening, setListening] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState<boolean>(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onInterimRef = useRef(options.onInterim);
  const onFinalRef = useRef(options.onFinal);

  useEffect(() => {
    onInterimRef.current = options.onInterim;
    onFinalRef.current = options.onFinal;
  }, [options.onInterim, options.onFinal]);

  useEffect(() => {
    const stored = readStoredSpeaker();
    if (stored) {
      queueMicrotask(() => setSpeakerEnabled(true));
    }
  }, []);

  const cancelSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerEnabled((prev) => {
      const next = !prev;
      if (!next) cancelSpeech();
      try {
        window.localStorage.setItem(SPEAKER_KEY, next ? "1" : "0");
      } catch {
        // Storage may be blocked in private browsing.
      }
      return next;
    });
  }, [cancelSpeech]);

  const speak = useCallback(
    (rawText: string) => {
      if (!speakerEnabled || !ttsSupported || typeof window === "undefined") return;
      const clean = stripForSpeech(rawText);
      if (!clean) return;
      cancelSpeech();
      const utterance = new SpeechSynthesisUtterance(clean);
      const voices = window.speechSynthesis.getVoices();
      const indian = voices.find((v) => v.lang.toLowerCase().startsWith("en-in"));
      if (indian) utterance.voice = indian;
      utterance.lang = indian?.lang ?? "en-IN";
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    },
    [speakerEnabled, ttsSupported, cancelSpeech],
  );

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    cancelSpeech();
    recognitionRef.current?.abort();

    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalText = "";
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? "";
        if (res.isFinal) finalText += transcript;
        else interim += transcript;
      }
      if (interim.trim()) onInterimRef.current(interim.trim());
    };

    recognition.onerror = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const trimmed = finalText.trim();
      if (trimmed) onFinalRef.current(trimmed);
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  }, [cancelSpeech]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      cancelSpeech();
    };
  }, [cancelSpeech]);

  return useMemo(
    () => ({
      micSupported,
      ttsSupported,
      listening,
      speakerEnabled,
      startListening,
      stopListening,
      toggleSpeaker,
      speak,
      cancelSpeech,
    }),
    [
      micSupported,
      ttsSupported,
      listening,
      speakerEnabled,
      startListening,
      stopListening,
      toggleSpeaker,
      speak,
      cancelSpeech,
    ],
  );
}
