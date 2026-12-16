import React, { useState, useRef, useEffect, memo } from 'react';
import { MicIcon, StopCircleIcon, SaveIcon, PlayIcon, PauseIcon, VideoIcon, ChevronLeftIcon } from './Icons';
import Tooltip from './ui/tooltip';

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

    return <span className="text-xs text-red-200 font-mono w-10">{formatTime(time)}</span>;
});

const MeetingRecorder = ({ onRecordingComplete }) => {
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
        setIsRecording(true);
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

            // 2. Get Streams
            let desktopStream = null;
            if (window.electron.platform === 'darwin') {
                desktopStream = await navigator.mediaDevices.getDisplayMedia({
                    video: true,
                    audio: true
                });
            } else {
                const response = await window.electron.getAudioSources();
                if (!response.success) throw new Error(response.error);

                // Default to first source (Primary Screen)
                const sourceId = response.sources[0]?.id;
                if (!sourceId) throw new Error("No screen source found for audio");

                desktopStream = await navigator.mediaDevices.getUserMedia({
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
            }

            const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });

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

            recorder.start(1000);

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
                audioRec.start(1000);
            } else {
                audioRecorderRef.current = null;
            }

        } catch (e) {
            console.error("Recording Start Error:", e);
            setError("Failed to start recording: " + e.message);
            stopRecordingAndCleanup();
            setIsRecording(false);
        }
    };

    const stopRecording = () => {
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
            
            {isRecording ? (
                <div className="flex items-center translate-y-1 gap-2 bg-red-900/30 border border-red-500/50 rounded-full pl-3 pr-1 py-1 animate-pulse z-50">
                    <RecordingTimer isRecording={isRecording} />
                    <Tooltip content="Stop Recording">
                        <button 
                            onClick={stopRecording}
                            className="p-1 rounded-full bg-red-600 hover:bg-red-500 text-white transition-colors"
                        >
                            <StopCircleIcon />
                        </button>
                    </Tooltip>
                </div>
            ) : (
                <div className="flex items-center bg-neutral-800/50 rounded-full border border-neutral-700/50 overflow-hidden transition-all translate-y-[2px] translate-x-1 duration-300"
                     style={{ maxWidth: isExpanded ? '120px' : '27px' }}
                >
                    <div className={`flex items-center gap-1 px-1 transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 w-[0px] '}`}>
                        <Tooltip content="Record Audio" disabled={!isExpanded}>
                            <button
                                onClick={() => startRecording('audio')}
                                className="p-1.5 hover:text-emerald-400 text-neutral-400 transition-colors"
                            >
                                <MicIcon />
                            </button>
                        </Tooltip>
                        <Tooltip content="Record Screen" disabled={!isExpanded}>
                            <button
                                onClick={() => startRecording('video')}
                                className="p-1.5 hover:text-emerald-400 text-neutral-400 transition-colors"
                            >
                                <VideoIcon />
                            </button>
                        </Tooltip>
                    </div>

                    <Tooltip content={isExpanded ? "Collapse" : "Record Audio/Screen"}>
                        <button
                            onClick={() => setIsExpanded(!isExpanded)}
                            className={`p-1 -translate-x-2 w-fit text-neutral-400 hover:text-white transition-transform duration-300 ${isExpanded ? 'rotate-180' : 'rotate-0'}`}
                        >
                            <ChevronLeftIcon />
                        </button>
                    </Tooltip>
                </div>
            )}
        </div>
    );
};

export default MeetingRecorder;

