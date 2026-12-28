import React, {useEffect, useRef, useState} from 'react';
import {Mic, Square, X} from 'lucide-react';

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: {readonly transcript: string};
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface VoiceMemoInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
}

export const VoiceMemoInput: React.FC<VoiceMemoInputProps> = ({
  value,
  onChange,
  placeholder = 'メモを入力（音声ボタンで音声入力）',
  label = 'メモ / 音声メモ',
}) => {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
    setInterimText('');
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, []);

  const handleToggleVoice = () => {
    setVoiceError(null);
    if (isListening) {
      stopListening();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'この端末は音声入力に非対応です（キーボードのマイクボタンも利用できます）'
      );
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'ja-JP';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (e) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            finalChunk += text;
          } else {
            interimChunk += text;
          }
        }
        setInterimText(interimChunk);
        if (finalChunk.trim()) {
          const cur = valueRef.current.trim();
          onChangeRef.current(cur ? `${cur} ${finalChunk.trim()}` : finalChunk.trim());
        }
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          setVoiceError('マイクの使用許可が必要です');
        } else if (e.error === 'no-speech') {
          setVoiceError('音声が検出されませんでした');
        } else if (e.error !== 'aborted') {
          setVoiceError(`音声入力エラー: ${e.error}`);
        }
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };
      rec.onend = () => {
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setVoiceError('音声入力を開始できませんでした');
      setIsListening(false);
      recognitionRef.current = null;
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[10px] font-bold text-slate-600">{label}</label>
        <div className="flex items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              aria-label="メモをクリア"
              className="h-6 px-1.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-500 hover:text-slate-900 flex items-center gap-0.5"
            >
              <X className="w-3 h-3" />
              <span>消去</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleVoice}
            className={`h-7 px-2 rounded-lg border text-[10.5px] font-extrabold flex items-center gap-1 transition-colors ${
              isListening
                ? 'bg-red-600 border-red-700 text-white animate-pulse'
                : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
            }`}
          >
            {isListening ? (
              <>
                <Square className="w-3 h-3 fill-current shrink-0" />
                <span>停止</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span>音声メモ</span>
              </>
            )}
          </button>
        </div>
      </div>
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-[#CA8A04] bg-white text-xs font-medium text-slate-900 resize-none leading-snug"
      />
      {isListening && (
        <div className="text-[10.5px] font-bold text-red-700 flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
          <span className="truncate">
            {interimText ? `認識中: ${interimText}` : 'お話しください...'}
          </span>
        </div>
      )}
      {voiceError && (
        <div className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          {voiceError}
        </div>
      )}
    </div>
  );
};
