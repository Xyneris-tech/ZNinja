import React, { useState, useRef, useEffect, memo } from 'react';
import { MicIcon, StopCircleIcon, SaveIcon, PlayIcon, PauseIcon, VideoIcon } from './Icons';
import Tooltip from './ui/tooltip';

const RecordTriggerIcon = ({ className = "h-[18px] w-[18px]" }) => (
    <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
    >
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none" />
    </svg>
);

// Extracted Timer Component to prevent parent re-renders
const RecordingTimer = memo(({ isRecording }) => {
    const [time, setTime] = useState(0);

    useEffect(() => {
        let interval;
        if (isRecording) {
            setTime(0);
            interval = setInterval(() => {
                setTime(prev => prev + 1);
            }, 1000);
        } else {
            setTime(0);
        }
        return () => clearInterval(interval);
    }, [isRecording]);

    const formatTime = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    if (!isRecording) return null;

    return <span className="text-xs text-neutral-200 font-mono tabular-nums">{formatTime(time)}</span>;
});

const MeetingRecorder = ({ onRecordingComplete }) => {
    const [isPreparing, setIsPreparing] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    // Removed recordingTime state from here to prevent re-renders
    const [error, setError] = useState(null);
    const [reviewMode, setReviewMode] = useState(false);
    const [recordedBlob, setRecordedBlob] = useState(null);
    const [audioOnlyBlob, setAudioOnlyBlob] = useState(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [mode, setMode] = useState('audio'); // 'audio' | 'video'
    const [isExpanded, setIsExpanded] = useState(false);
    const [previewUrl, setPreviewUrl] = useState(null);
    
    // Refs for cleanup
    const mediaRecorderRef = useRef(null);
    const audioRecorderRef = useRef(null);
    const audioContextRef = useRef(null);
    const streamsRef = useRef([]);
    const chunksRef = useRef([]);
    const audioChunksRef = useRef([]);
    const audioRef = useRef(null);
    const cancelledStartRef = useRef(false);

    useEffect(() => {
        if (!recordedBlob || mode !== 'video') {
            setPreviewUrl(null);
            return;
        }
        const url = URL.createObjectURL(recordedBlob);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [recordedBlob, mode]);

    useEffect(() => {
        return () => {
            stopRecordingAndCleanup();
            if (audioRef.current?.src) {
                URL.revokeObjectURL(audioRef.current.src);
                audioRef.current = null;
            }
        };
    }, []);

    const stopRecordingAndCleanup = () => {
        // Stop all tracks
        if (streamsRef.current) {
            streamsRef.current.forEach(stream => {
                 if (stream) stream.getTracks().forEach(track => track.stop());
            });
            streamsRef.current = [];
        }

        // Close Audio Context
        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
            audioContextRef.current.close().catch(console.error);
        }
    };

    const startRecording = async (selectedMode) => {
        setError(null);
        cancelledStartRef.current = false;
        setIsPreparing(true);
        setIsRecording(false);
        setMode(selectedMode);
        setIsExpanded(false); // Collapse menu on start
        chunksRef.current = [];
        audioChunksRef.current = [];
        setAudioOnlyBlob(null);

        try {
            // 1. Get Sources from Electron
            if (!window.electron || !window.electron.getAudioSources) {
                throw new Error("Electron Audio API not found");
            }

            // 1. Request microphone permission if supported (macOS)
            if (window.electron.requestMicPermission) {
                await window.electron.requestMicPermission();
            }

            // 2. Get Desktop + Mic Streams in parallel to minimize startup delay
            const getDesktopStream = async () => {
                if (window.electron.platform === 'darwin') {
                    return navigator.mediaDevices.getDisplayMedia({
                        video: true,
                        audio: true
                    });
                }
                const response = await window.electron.getAudioSources();
                if (!response.success) throw new Error(response.error);

                // Default to first source (Primary Screen)
                const sourceId = response.sources[0]?.id;
                if (!sourceId) throw new Error("No screen source found for audio");

                return navigator.mediaDevices.getUserMedia({
                    audio: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: sourceId
                        }
                    },
                    video: {
                        mandatory: {
                            chromeMediaSource: 'desktop',
                            chromeMediaSourceId: sourceId
                        }
                    }
                });
            };

            const [desktopStream, micStream] = await Promise.all([
                getDesktopStream(),
                navigator.mediaDevices.getUserMedia({ audio: true })
            ]);

            if (cancelledStartRef.current) {
                [desktopStream, micStream].filter(Boolean).forEach(s => s.getTracks().forEach(t => t.stop()));
                setIsPreparing(false);
                return;
            }

            streamsRef.current = [desktopStream, micStream].filter(Boolean);

            // 3. Mix Streams logic
            let finalStream;
            
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            const ctx = new AudioContext();
            audioContextRef.current = ctx;
            const dest = ctx.createMediaStreamDestination();

            if (desktopStream && desktopStream.getAudioTracks().length > 0) {
                const desktopSource = ctx.createMediaStreamSource(desktopStream);
                desktopSource.connect(dest);
            } else {
                console.warn('No system audio track available; recording microphone only.');
            }

            const micSource = ctx.createMediaStreamSource(micStream);
            micSource.connect(dest);

            const mixedAudioTrack = dest.stream.getAudioTracks()[0];

            if (selectedMode === 'video') {
                const videoTrack = desktopStream?.getVideoTracks()[0];
                finalStream = videoTrack ? new MediaStream([videoTrack, mixedAudioTrack]) : new MediaStream([mixedAudioTrack]);
            } else {
                finalStream = new MediaStream([mixedAudioTrack]);
            }

            // 4. Record
            const mimeType = selectedMode === 'video' 
                ? 'video/webm; codecs=vp9,opus' 
                : 'audio/webm; codecs=opus';
                
            const options = MediaRecorder.isTypeSupported(mimeType) ? { mimeType } : {};

            const recorder = new MediaRecorder(finalStream, options);
            mediaRecorderRef.current = recorder;

            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) {
                    chunksRef.current.push(e.data);
                }
            };

            recorder.onstop = () => {
                const type = selectedMode === 'video' ? 'video/webm' : 'audio/webm';
                const blob = new Blob(chunksRef.current, { type });
                if (blob.size > 0) {
                    setRecordedBlob(blob);
                    setReviewMode(true);
                    setIsRecording(false);
                } else {
                    console.error("Recorded blob is empty");
                    setError("Recording failed: Empty data");
                    stopRecordingAndCleanup();
                    setIsRecording(false);
                }
            };

            recorder.onstart = () => {
                setIsPreparing(false);
                setIsRecording(true);
            };

            recorder.start(250);

            // In video mode, also record an audio-only track so analysis sends lightweight audio instead of video frames
            if (selectedMode === 'video' && mixedAudioTrack) {
                const audioMime = 'audio/webm; codecs=opus';
                const audioOptions = MediaRecorder.isTypeSupported(audioMime) ? { mimeType: audioMime } : {};
                const audioOnlyStream = new MediaStream([mixedAudioTrack]);
                const audioRec = new MediaRecorder(audioOnlyStream, audioOptions);
                audioRecorderRef.current = audioRec;
                audioRec.ondataavailable = (e) => {
                    if (e.data && e.data.size > 0) {
                        audioChunksRef.current.push(e.data);
                    }
                };
                audioRec.onstop = () => {
                    const aBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                    if (aBlob.size > 0) {
                        setAudioOnlyBlob(aBlob);
                    }
                };
                audioRec.start(250);
            } else {
                audioRecorderRef.current = null;
            }

        } catch (e) {
            console.error("Recording Start Error:", e);
            setError("Failed to start recording: " + e.message);
            stopRecordingAndCleanup();
            setIsPreparing(false);
            setIsRecording(false);
        }
    };

    const stopRecording = () => {
        if (isPreparing) {
            cancelledStartRef.current = true;
            setIsPreparing(false);
            stopRecordingAndCleanup();
            return;
        }
         if (audioRecorderRef.current && audioRecorderRef.current.state !== 'inactive') {
            audioRecorderRef.current.stop();
        }
         if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
            stopRecordingAndCleanup();
        }
    };

    const handleDiscard = () => {
        if (audioRef.current) {
            audioRef.current.pause();
            if (audioRef.current.src) URL.revokeObjectURL(audioRef.current.src);
            audioRef.current = null;
        }
        setReviewMode(false);
        setRecordedBlob(null);
        setAudioOnlyBlob(null);
        setIsPlaying(false);
    };

    const handleTranscribe = () => {
        const blobToAnalyze = (mode === 'video' && audioOnlyBlob) ? audioOnlyBlob : recordedBlob;
        if (!blobToAnalyze) return;
        if (audioRef.current && isPlaying) {
            audioRef.current.pause();
            setIsPlaying(false);
        }
        const reader = new FileReader();
        reader.readAsDataURL(blobToAnalyze);
        reader.onloadend = () => {
            onRecordingComplete(reader.result);
        };
    };

    const handleSave = async () => {
        if (!recordedBlob) return;
        
        if (!window.electron || !window.electron.saveFile) {
            setError("Update Required: Please restart app.");
            return;
        }

        setError("Saving..."); 

        const reader = new FileReader();
        // Use ArrayBuffer for performance
        reader.readAsArrayBuffer(recordedBlob);
        reader.onloadend = async () => {
            const buffer = new Uint8Array(reader.result);
            try {
                const ext = 'webm';
                const prefix = mode === 'video' ? 'recording' : 'meeting';

                const result = await window.electron.saveFile({ 
                    buffer: buffer, // Send Uint8Array directly
                    defaultName: `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`
                });
                
                if (result.success) {
                    setError("Saved successfully!");
                    setTimeout(() => setError(null), 3000);
                } else if (result.error !== 'Cancelled') {
                    setError('Save failed: ' + result.error);
                } else {
                    setError(null); 
                }
            } catch (e) {
                setError("Save error: " + e.message);
            }
        };
    };

    const togglePlayback = () => {
        if (!audioRef.current) {
            const url = URL.createObjectURL(recordedBlob);
            const audio = new Audio(url);
            audio.onended = () => setIsPlaying(false);
            audioRef.current = audio;
        }

        if (isPlaying) {
            audioRef.current.pause();
        } else {
            audioRef.current.play();
        }
        setIsPlaying(!isPlaying);
    };

    if (reviewMode && recordedBlob) {
         if (mode === 'video') {
             return (
                <div className="flex flex-col gap-2 bg-neutral-800 p-2 absolute bottom-36 right-4 rounded-lg border border-neutral-600 shadow-xl z-50">
                    {previewUrl && <video src={previewUrl} controls className="w-52 rounded bg-black" />}
                    <div className="flex items-center justify-between gap-2">
                        <button 
                            onClick={handleSave}
                            className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white text-xs rounded flex items-center gap-1"
                        >
                           <SaveIcon className="w-3 h-3"/> Save
                        </button>
                        <button 
                            onClick={handleTranscribe}
                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded"
                        >
                            Analyze
                        </button>
                        <button 
                            onClick={handleDiscard}
                            className="p-1 hover:text-red-400 text-neutral-300"
                        >
                            <StopCircleIcon className="w-4 h-4" />
                        </button>
                    </div>
                </div>
             );
         }

        return (
            <div className="flex items-center gap-2 bg-neutral-800 p-1.5 absolute bottom-40 w-fit right-4 rounded-lg border border-neutral-600 shadow-xl">
                 <button 
                    onClick={togglePlayback}
                    className="p-1 hover:text-emerald-400 text-neutral-300" 
                 >
                    {isPlaying ? <PauseIcon /> : <PlayIcon />}
                 </button>
                 <div className="h-4 w-[1px] bg-neutral-600 mx-1"></div>
                 <button 
                    onClick={handleSave}
                    className="p-1 hover:text-blue-400 text-neutral-300" 
                 >
                    <SaveIcon/>
                 </button>
                 <button 
                    onClick={handleTranscribe}
                    className="px-2 py-0.5 whitespace-nowrap bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded" 
                 >
                    Analyze
                 </button>
                 <div className="h-4 w-[1px] bg-neutral-600 mx-1"></div>
                 <button 
                    onClick={handleDiscard}
                    className="p-1 hover:text-red-400 text-neutral-300"
                 >
                    <StopCircleIcon className="w-4 h-4" />
                 </button>
            </div>
        );
    }

    return (
        <div className="flex items-center gap-2 relative">
            {error && (
                <span className="text-xs text-red-500 max-w-[150px] truncate absolute right-full mr-2" >
                    {error}
                </span>
            )}
            
            {isPreparing ? (
                <Tooltip content="Starting recording (click to cancel)">
                    <button
                        type="button"
                        onClick={stopRecording}
                        className="h-8 w-8 rounded-full hover:bg-white/10 text-neutral-300 flex items-center justify-center transition-colors"
                        aria-label="Starting recording, click to cancel"
                    >
                        <div className="w-[16px] h-[16px] border-2 border-neutral-300 border-t-transparent rounded-full animate-spin" />
                    </button>
                </Tooltip>
            ) : isRecording ? (
                <div className="flex items-center gap-1.5 h-8 px-1 z-50">
                    <div className="flex items-center gap-[2px] h-4" aria-hidden="true">
                        <span className="w-[2px] h-2 bg-red-400/90 rounded-full animate-pulse" style={{ animationDelay: '0ms', animationDuration: '800ms' }} />
                        <span className="w-[2px] h-3.5 bg-red-400 rounded-full animate-pulse" style={{ animationDelay: '180ms', animationDuration: '800ms' }} />
                        <span className="w-[2px] h-2.5 bg-red-400/90 rounded-full animate-pulse" style={{ animationDelay: '360ms', animationDuration: '800ms' }} />
                        <span className="w-[2px] h-3 bg-red-400 rounded-full animate-pulse" style={{ animationDelay: '540ms', animationDuration: '800ms' }} />
                    </div>
                    <RecordingTimer isRecording={isRecording} />
                    <Tooltip content="Stop Recording">
                        <button
                            type="button"
                            onClick={stopRecording}
                            className="h-6 w-6 rounded-md hover:bg-white/10 text-red-400 hover:text-red-300 flex items-center justify-center transition-colors"
                            aria-label="Stop Recording"
                        >
                            <span className="w-2.5 h-2.5 bg-current rounded-[2px]" />
                        </button>
                    </Tooltip>
                </div>
            ) : (
                <div className="relative flex items-center">
                    <Tooltip content="Record Audio / Screen" disabled={isExpanded}>
                        <button
                            type="button"
                            onClick={() => setIsExpanded((prev) => !prev)}
                            aria-haspopup="true"
                            aria-expanded={isExpanded}
                            aria-label="Record Audio or Screen"
                            className={`h-8 w-8 rounded-full flex items-center justify-center transition-all duration-200 hover:bg-white/10 ${
                                isExpanded ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            <RecordTriggerIcon className="h-[18px] w-[18px]" />
                        </button>
                    </Tooltip>

                    {isExpanded && (
                        <>
                            <div
                                className="fixed inset-0 z-[1000]"
                                onClick={() => setIsExpanded(false)}
                            />
                            <div
                                role="menu"
                                style={{
                                    background: 'linear-gradient(160deg, #1f1f25 0%, #141418 100%)',
                                    border: '1px solid rgba(255, 255, 255, 0.1)',
                                    boxShadow: '0 22px 48px -10px rgba(0, 0, 0, 0.75), 0 1px 0 0 rgba(255, 255, 255, 0.06) inset',
                                }}
                                className="absolute bottom-full left-0 mb-2 p-1.5 rounded-[16px] backdrop-blur-[18px] z-[1001] min-w-[164px] flex flex-col gap-0.5"
                            >
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => startRecording('audio')}
                                    className="w-full h-[34px] px-2.5 rounded-[10px] flex items-center gap-2.5 text-[13px] font-medium text-[#f4f4f6] hover:bg-white/[0.065] transition-colors text-left"
                                >
                                    <MicIcon className="w-4 h-4 text-[#8e8d95] flex-shrink-0" />
                                    <span>Record Audio</span>
                                </button>
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => startRecording('video')}
                                    className="w-full h-[34px] px-2.5 rounded-[10px] flex items-center gap-2.5 text-[13px] font-medium text-[#f4f4f6] hover:bg-white/[0.065] transition-colors text-left"
                                >
                                    <VideoIcon className="w-4 h-4 text-[#8e8d95] flex-shrink-0" />
                                    <span>Record Screen</span>
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default MeetingRecorder;

