
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage, Blob } from '@google/genai';
import { Persona, Message } from './types';
import { SYSTEM_INSTRUCTIONS, VOICES } from './constants';
import { encode, decode, decodeAudioData } from './utils/audio';
import HelplineList from './components/HelplineList';
import VoiceVisualizer from './components/VoiceVisualizer';

const App: React.FC = () => {
  const [persona, setPersona] = useState<Persona | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [transcript, setTranscript] = useState<Message[]>([]);
  const [activeText, setActiveText] = useState({ user: '', assistant: '' });
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);

  const sessionRef = useRef<any>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const micStreamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<number | null>(null);

  const isMutedRef = useRef(false);
  const currentInputTranscriptionRef = useRef('');
  const currentOutputTranscriptionRef = useRef('');

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const cleanupSession = useCallback(() => {
    if (sessionRef.current) {
      try { sessionRef.current.close(); } catch(e) {}
      sessionRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(track => track.stop());
      micStreamRef.current = null;
    }
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }
    sourcesRef.current.forEach(source => {
      try { source.stop(); } catch(e) {}
    });
    sourcesRef.current.clear();
    
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    setIsConnected(false);
    setIsConnecting(false);
    setIsAiSpeaking(false);
    setCallSeconds(0);
    nextStartTimeRef.current = 0;
    currentInputTranscriptionRef.current = '';
    currentOutputTranscriptionRef.current = '';
    setActiveText({ user: '', assistant: '' });
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted(prev => {
      const newVal = !prev;
      isMutedRef.current = newVal;
      return newVal;
    });
  }, []);

  const handleEndSession = useCallback(() => {
    cleanupSession();
    setPersona(null);
    setTranscript([]);
  }, [cleanupSession]);

  const handleConnect = async (selectedPersona: Persona) => {
    if (isConnecting) return;
    setIsConnecting(true);
    setPersona(selectedPersona);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      inputAudioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      outputAudioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setIsConnected(true);
            setIsConnecting(false);
            
            // Start Call Timer
            timerRef.current = window.setInterval(() => {
              setCallSeconds(prev => prev + 1);
            }, 1000);

            const source = inputAudioCtxRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = inputAudioCtxRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;

            scriptProcessor.onaudioprocess = (e) => {
              if (isMutedRef.current) return;
              const inputData = e.inputBuffer.getChannelData(0);
              const l = inputData.length;
              const int16 = new Int16Array(l);
              for (let i = 0; i < l; i++) {
                int16[i] = inputData[i] * 32768;
              }
              const pcmBlob: Blob = {
                data: encode(new Uint8Array(int16.buffer)),
                mimeType: 'audio/pcm;rate=16000',
              };
              
              sessionPromise.then((session) => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };

            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioCtxRef.current!.destination);

            sessionPromise.then(session => {
              session.sendRealtimeInput({
                text: "Hello! Please introduce yourself as my Didi or Bhaiya as per your instructions and assure me that this is a private safe space."
              });
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.outputTranscription) {
              const text = message.serverContent.outputTranscription.text;
              currentOutputTranscriptionRef.current += text;
              setActiveText(prev => ({ ...prev, assistant: currentOutputTranscriptionRef.current }));
            } else if (message.serverContent?.inputTranscription) {
              const text = message.serverContent.inputTranscription.text;
              currentInputTranscriptionRef.current += text;
              setActiveText(prev => ({ ...prev, user: currentInputTranscriptionRef.current }));
            }

            if (message.serverContent?.turnComplete) {
              const finalUser = currentInputTranscriptionRef.current;
              const finalAssistant = currentOutputTranscriptionRef.current;
              
              setTranscript(prev => [
                ...prev,
                { role: 'user' as const, text: finalUser, timestamp: Date.now() },
                { role: 'assistant' as const, text: finalAssistant, timestamp: Date.now() }
              ].filter(m => m.text.trim() !== ''));
              
              currentInputTranscriptionRef.current = '';
              currentOutputTranscriptionRef.current = '';
              setActiveText({ user: '', assistant: '' });
              setIsAiSpeaking(false);
            }

            const audioData = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (audioData && outputAudioCtxRef.current) {
              setIsAiSpeaking(true);
              const ctx = outputAudioCtxRef.current;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              
              const buffer = await decodeAudioData(decode(audioData), ctx, 24000, 1);
              const source = ctx.createBufferSource();
              source.buffer = buffer;
              source.connect(ctx.destination);
              source.addEventListener('ended', () => {
                sourcesRef.current.delete(source);
                if (sourcesRef.current.size === 0) setIsAiSpeaking(false);
              });
              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += buffer.duration;
              sourcesRef.current.add(source);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => {
                try { s.stop(); } catch(e) {}
              });
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
              setIsAiSpeaking(false);
            }
          },
          onerror: (e) => {
            console.error('Session error:', e);
            cleanupSession();
          },
          onclose: () => {
            cleanupSession();
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES[selectedPersona] } },
          },
          systemInstruction: SYSTEM_INSTRUCTIONS[selectedPersona],
          outputAudioTranscription: {},
          inputAudioTranscription: {},
        },
      });

      sessionRef.current = await sessionPromise;
    } catch (err) {
      console.error('Failed to connect:', err);
      setIsConnecting(false);
      cleanupSession();
    }
  };

  const themeColor = persona === Persona.DIDI ? 'pink' : 'blue';

  if (!persona) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center overflow-hidden">
        <div className="mesh-bg"></div>
        <div className="max-w-4xl w-full space-y-16 animate-float relative z-10">
          <header className="space-y-6">
            <div className="inline-flex items-center gap-2 px-6 py-2 rounded-full glass border border-white text-green-600 font-bold text-xs tracking-widest uppercase shadow-sm">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
              Live & Secure Safe Space
            </div>
            <h1 className="text-6xl lg:text-8xl font-black text-gray-900 tracking-tighter leading-none">
              Speak Your <br/><span className="text-transparent bg-clip-text bg-gradient-to-r from-pink-500 via-purple-500 to-indigo-500">Heart Out.</span>
            </h1>
            <p className="text-xl text-gray-500 max-w-2xl mx-auto leading-relaxed font-medium">
              We understand. Talking to parents can be tough. <br/>
              Didi and Bhaiya are here to listen with love and zero judgment.
            </p>
          </header>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            <button
              onClick={() => handleConnect(Persona.DIDI)}
              className="group glass p-10 rounded-[4rem] text-left hover:scale-105 transition-all shadow-2xl border-0 bg-white/40"
            >
              <div className="w-20 h-20 bg-pink-500 rounded-3xl flex items-center justify-center mb-8 shadow-xl shadow-pink-200 group-hover:rotate-6 transition-transform">
                <span className="text-3xl text-white">👩‍💼</span>
              </div>
              <h2 className="text-4xl font-black text-gray-800 mb-4 tracking-tight">Didi</h2>
              <p className="text-gray-500 text-lg leading-relaxed mb-8">
                A patient, loving elder sister. She listens before she speaks.
              </p>
              <div className="flex items-center gap-3 text-pink-600 font-bold">
                Call Didi <span className="group-hover:translate-x-2 transition-transform">→</span>
              </div>
            </button>

            <button
              onClick={() => handleConnect(Persona.BHAIYA)}
              className="group glass p-10 rounded-[4rem] text-left hover:scale-105 transition-all shadow-2xl border-0 bg-white/40"
            >
              <div className="w-20 h-20 bg-blue-500 rounded-3xl flex items-center justify-center mb-8 shadow-xl shadow-blue-200 group-hover:-rotate-6 transition-transform">
                <span className="text-3xl text-white">👨‍💼</span>
              </div>
              <h2 className="text-4xl font-black text-gray-800 mb-4 tracking-tight">Bhaiya</h2>
              <p className="text-gray-500 text-lg leading-relaxed mb-8">
                A protective, strong elder brother. He's here to guide you.
              </p>
              <div className="flex items-center gap-3 text-blue-600 font-bold">
                Call Bhaiya <span className="group-hover:translate-x-2 transition-transform">→</span>
              </div>
            </button>
          </div>

          <footer className="pt-10 text-gray-400 text-sm font-medium">
             Privacy Focused • No Data Stored • 100% Anonymous
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${themeColor === 'pink' ? 'mesh-pink' : 'mesh-blue'} flex flex-col transition-all duration-1000 p-4 lg:p-10 overflow-hidden`}>
      <main className="max-w-7xl mx-auto w-full flex-1 flex flex-col lg:flex-row gap-8 pb-4">
        
        {/* Call UI Screen */}
        <div className="flex-[2] glass rounded-[3rem] lg:rounded-[4rem] p-6 lg:p-12 flex flex-col items-center relative overflow-hidden shadow-2xl bg-white/30 border-white/40">
          
          {/* Top Status */}
          <div className="w-full flex flex-col items-center mt-4 lg:mt-0">
             <div className="flex items-center gap-2 mb-1">
               <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-gray-300'}`}></span>
               <span className="text-[10px] font-bold text-gray-500 uppercase tracking-[0.2em]">
                 {isConnected ? 'Private Call' : 'Connecting...'}
               </span>
             </div>
             <p className="text-sm font-bold text-gray-400 font-mono tracking-widest">
               {isConnected ? formatTime(callSeconds) : '00:00'}
             </p>
          </div>

          {/* Caller Identity */}
          <div className="flex-1 flex flex-col items-center justify-center w-full space-y-10 lg:space-y-12">
            <div className="relative group">
               {/* Pulsating Ring Effect */}
               {isAiSpeaking && (
                 <>
                   <div className={`absolute -inset-4 rounded-full ${themeColor === 'pink' ? 'bg-pink-400/20' : 'bg-blue-400/20'} animate-ping opacity-75`}></div>
                   <div className={`absolute -inset-8 rounded-full ${themeColor === 'pink' ? 'bg-pink-300/10' : 'bg-blue-300/10'} animate-ping opacity-50`}></div>
                 </>
               )}
               
               <div className={`relative w-40 h-40 lg:w-52 lg:h-52 rounded-full glass shadow-2xl flex items-center justify-center transition-all duration-700 overflow-hidden border-2 ${isAiSpeaking ? 'border-white scale-105' : 'border-white/20'}`}>
                 <span className={`text-6xl font-black ${themeColor === 'pink' ? 'text-pink-500' : 'text-blue-500'}`}>
                   {persona === Persona.DIDI ? 'D' : 'B'}
                 </span>
                 {/* Voice Visualizer Overlay */}
                 <div className="absolute inset-0 flex items-end justify-center pb-8 bg-gradient-to-t from-white/20 to-transparent">
                    <VoiceVisualizer isActive={isAiSpeaking} color={themeColor === 'pink' ? 'bg-pink-500' : 'bg-blue-500'} />
                 </div>
               </div>
            </div>

            <div className="text-center space-y-2">
              <h2 className="text-4xl lg:text-5xl font-black text-gray-800 tracking-tighter">
                {persona === Persona.DIDI ? 'Didi' : 'Bhaiya'}
              </h2>
              <p className="text-gray-400 font-medium italic">
                {isAiSpeaking ? "Didi is speaking..." : isConnected ? "Listening to you..." : "Calling..."}
              </p>
            </div>

            {/* Subtitles Area (Live Text) */}
            <div className="w-full max-w-lg min-h-[60px] px-6 py-4 rounded-2xl bg-black/5 backdrop-blur-sm border border-white/30 text-center">
              {activeText.user ? (
                <p className="text-gray-500 italic text-lg leading-tight font-medium">"{activeText.user}"</p>
              ) : activeText.assistant ? (
                <p className="text-lg font-bold text-gray-700 leading-tight">
                  {activeText.assistant}
                </p>
              ) : (
                <p className="text-sm text-gray-400 font-bold uppercase tracking-widest opacity-40">Conversation Active</p>
              )}
            </div>
          </div>

          {/* Call Control Center */}
          <div className="w-full max-w-md flex items-center justify-around pb-6 lg:pb-0">
            {/* Mute Button */}
            <button
              onClick={toggleMute}
              className={`group flex flex-col items-center gap-3 transition-all ${isMuted ? 'scale-110' : 'hover:scale-105'}`}
            >
              <div className={`w-16 h-16 rounded-full flex items-center justify-center shadow-xl transition-all border-2 ${
                isMuted 
                ? 'bg-red-500 border-red-400 text-white' 
                : 'bg-white/60 border-white text-gray-600 hover:bg-white'
              }`}>
                <span className="text-2xl">{isMuted ? '🔇' : '🎙️'}</span>
              </div>
              <span className={`text-[10px] font-black uppercase tracking-[0.2em] ${isMuted ? 'text-red-500' : 'text-gray-400'}`}>
                {isMuted ? 'Muted' : 'Mute'}
              </span>
            </button>

            {/* End Call Button */}
            <button
              onClick={handleEndSession}
              className="group flex flex-col items-center gap-3 hover:scale-110 active:scale-95 transition-all"
            >
              <div className="w-20 h-20 rounded-full bg-red-600 flex items-center justify-center shadow-2xl shadow-red-200 border-4 border-white/20 text-white">
                 <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 rotate-[135deg]" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
                 </svg>
              </div>
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-red-600">End Call</span>
            </button>

            {/* Transcription History Toggle / Button */}
            <div className="group flex flex-col items-center gap-3 opacity-40 hover:opacity-100 transition-all cursor-not-allowed">
              <div className="w-16 h-16 rounded-full bg-white/60 border-2 border-white flex items-center justify-center text-gray-600">
                <span className="text-2xl">📝</span>
              </div>
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">History</span>
            </div>
          </div>
        </div>

        {/* Sidebar Info */}
        <div className="flex-1 flex flex-col gap-6 w-full lg:max-w-xs">
          <HelplineList themeColor={themeColor} />
          
          <div className="glass rounded-[3rem] p-6 flex flex-col flex-1 overflow-hidden min-h-[250px] shadow-sm bg-white/20 border-white/30">
            <h3 className="text-gray-800 font-bold mb-4 text-[10px] uppercase tracking-widest opacity-40 flex items-center gap-2">
              <span className="w-1 h-1 rounded-full bg-gray-400"></span>
              Live Transcript
            </h3>
            <div className="flex-1 overflow-y-auto space-y-4 pr-2 custom-scrollbar">
              {transcript.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center opacity-30">
                  <p className="text-xs italic font-medium px-4">Baat shuru karein, aapki saari baatein yahan confidential hain.</p>
                </div>
              ) : (
                transcript.map((m, idx) => (
                  <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} animate-fade-in`}>
                    <div className={`p-3 shadow-sm text-xs leading-relaxed rounded-2xl max-w-[90%] ${
                      m.role === 'user' 
                      ? 'bg-gray-800 text-white rounded-tr-none' 
                      : 'bg-white text-gray-700 rounded-tl-none border border-gray-100'
                    }`}>
                      {m.text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Full Screen Connection Overlay */}
      {isConnecting && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-3xl z-50 flex flex-col items-center justify-center p-8 text-center">
          <div className="relative mb-12">
             <div className="absolute inset-0 bg-pink-400/20 rounded-full animate-ping"></div>
             <div className={`w-28 h-28 border-4 rounded-full flex items-center justify-center animate-spin ${themeColor === 'pink' ? 'border-pink-100 border-t-pink-500' : 'border-blue-100 border-t-blue-500'}`}>
                <span className="text-3xl animate-pulse">📞</span>
             </div>
          </div>
          <h2 className={`text-5xl font-black mb-4 ${themeColor === 'pink' ? 'text-pink-600' : 'text-blue-600'} tracking-tighter`}>
            Connecting...
          </h2>
          <p className="text-gray-500 text-lg max-w-sm font-medium">
             Didi ko aapka call lag raha hai. Aapki baatein ekdum mehfooz hain.
          </p>
        </div>
      )}
    </div>
  );
};

export default App;
