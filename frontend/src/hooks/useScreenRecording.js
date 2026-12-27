import { useState, useRef, useCallback, useEffect } from "react";

/**
 * Custom hook for screen/tab recording with audio and webcam support
 * Features:
 * - Screen/Tab/Window capture
 * - Microphone audio overlay
 * - System audio capture (when supported)
 * - Webcam PiP overlay
 * - Recording timer
 * - Download/Preview functionality
 */
export function useScreenRecording() {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [recordingError, setRecordingError] = useState(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [countdownActive, setCountdownActive] = useState(false);
  const [countdown, setCountdown] = useState(3);
  
  // Webcam state
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [webcamStream, setWebcamStream] = useState(null);
  const [webcamPosition, setWebcamPosition] = useState("bottom-right"); // bottom-right, bottom-left, top-right, top-left

  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationFrameRef = useRef(null);
  const canvasRef = useRef(null);
  const webcamVideoRef = useRef(null);
  const screenVideoRef = useRef(null);
  const compositeAnimationRef = useRef(null);

  // Keep the original sources too. Stopping a mixed output does not stop
  // the microphone or screen capture used to produce it.
  const captureRef = useRef(null);
  const cameraRef = useRef(null);
  const cameraRequestRef = useRef(0);

  // Audio level visualization
  const startAudioVisualization = useCallback((stream) => {
    try {
      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 256;

      const source = audioContextRef.current.createMediaStreamSource(stream);
      source.connect(analyserRef.current);

      const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);

      const updateLevel = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        const average = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
        setAudioLevel(Math.min(100, (average / 128) * 100));
        animationFrameRef.current = requestAnimationFrame(updateLevel);
      };
      updateLevel();
    } catch (e) {
      console.warn("Audio visualization not supported:", e);
    }
  }, []);

  const stopAudioVisualization = useCallback(() => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  // Start webcam
  const startWebcam = useCallback(async () => {
    const request = ++cameraRequestRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: "user"
        },
        audio: false // Audio handled separately
      });
      if (request !== cameraRequestRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return null;
      }
      cameraRef.current?.getTracks().forEach(track => track.stop());
      cameraRef.current = stream;
      stream.getVideoTracks().forEach(track => {
        track.enabled = true;
      });
      setWebcamStream(stream);
      setWebcamEnabled(true);
      return stream;
    } catch (error) {
      console.warn("Could not access webcam:", error);
      setWebcamEnabled(false);
      return null;
    }
  }, []);

  // Stop webcam
  const stopWebcam = useCallback(() => {
    cameraRequestRef.current++;
    cameraRef.current?.getTracks().forEach(track => track.stop());
    cameraRef.current = null;
    setWebcamStream(null);
    setWebcamEnabled(false);
  }, []);

  // Toggle webcam
  const toggleWebcam = useCallback(async () => {
    if (webcamEnabled) {
      stopWebcam();
    } else {
      await startWebcam();
    }
  }, [webcamEnabled, startWebcam, stopWebcam]);

  // Composite screen + webcam onto canvas
  const startCompositing = useCallback((screenStream, webcamStream, canvasWidth, canvasHeight) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    canvasRef.current = canvas;
    const ctx = canvas.getContext("2d");

    // Create video elements for screen and webcam
    const screenVideo = document.createElement("video");
    screenVideo.srcObject = screenStream;
    screenVideo.muted = true;
    screenVideo.playsInline = true;
    screenVideo.autoplay = true;
    screenVideo.play().catch(() => {});
    screenVideoRef.current = screenVideo;

    const webcamVideo = document.createElement("video");
    webcamVideo.srcObject = webcamStream;
    webcamVideo.muted = true;
    webcamVideo.playsInline = true;
    webcamVideo.autoplay = true;
    webcamVideo.play().catch(() => {});
    webcamVideoRef.current = webcamVideo;

    // Webcam PiP settings
    const pipWidth = Math.round(canvasWidth * 0.2); // 20% of screen width
    const pipHeight = Math.round(pipWidth * 0.75); // 4:3 aspect ratio
    const margin = 20;

    const getWebcamPosition = (position) => {
      switch (position) {
        case "top-left":
          return { x: margin, y: margin };
        case "top-right":
          return { x: canvasWidth - pipWidth - margin, y: margin };
        case "bottom-left":
          return { x: margin, y: canvasHeight - pipHeight - margin };
        case "bottom-right":
        default:
          return { x: canvasWidth - pipWidth - margin, y: canvasHeight - pipHeight - margin };
      }
    };

    const drawFrame = () => {
      if (screenVideo.readyState < 2 || webcamVideo.readyState < 2) {
        compositeAnimationRef.current = requestAnimationFrame(drawFrame);
        return;
      }
      // Draw screen
      ctx.drawImage(screenVideo, 0, 0, canvasWidth, canvasHeight);

      // Draw webcam PiP with rounded corners
      if (webcamStream && webcamStream.active && webcamVideo.videoWidth > 0 && webcamVideo.videoHeight > 0) {
        const pos = getWebcamPosition(webcamPosition);
        const radius = 12;

        ctx.save();
        
        // Create rounded rectangle path
        ctx.beginPath();
        ctx.moveTo(pos.x + radius, pos.y);
        ctx.lineTo(pos.x + pipWidth - radius, pos.y);
        ctx.quadraticCurveTo(pos.x + pipWidth, pos.y, pos.x + pipWidth, pos.y + radius);
        ctx.lineTo(pos.x + pipWidth, pos.y + pipHeight - radius);
        ctx.quadraticCurveTo(pos.x + pipWidth, pos.y + pipHeight, pos.x + pipWidth - radius, pos.y + pipHeight);
        ctx.lineTo(pos.x + radius, pos.y + pipHeight);
        ctx.quadraticCurveTo(pos.x, pos.y + pipHeight, pos.x, pos.y + pipHeight - radius);
        ctx.lineTo(pos.x, pos.y + radius);
        ctx.quadraticCurveTo(pos.x, pos.y, pos.x + radius, pos.y);
        ctx.closePath();

        // Add border/glow
        ctx.strokeStyle = "rgba(139, 92, 246, 0.8)";
        ctx.lineWidth = 3;
        ctx.stroke();

        // Clip to rounded rectangle
        ctx.clip();
        
        // Draw webcam video
        ctx.drawImage(webcamVideo, pos.x, pos.y, pipWidth, pipHeight);
        
        ctx.restore();
      }

      compositeAnimationRef.current = requestAnimationFrame(drawFrame);
    };

    // Wait for videos to be ready
    Promise.all([
      new Promise(resolve => screenVideo.onloadedmetadata = resolve),
      new Promise(resolve => webcamVideo.onloadedmetadata = resolve)
    ]).then(() => {
      screenVideo.play().catch(() => {});
      webcamVideo.play().catch(() => {});
      drawFrame();
    });

    // Return canvas stream
    return canvas.captureStream(30);
  }, [webcamPosition]);

  const stopCompositing = useCallback(() => {
    if (compositeAnimationRef.current) {
      cancelAnimationFrame(compositeAnimationRef.current);
      compositeAnimationRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
      screenVideoRef.current = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
      webcamVideoRef.current = null;
    }
    canvasRef.current = null;
  }, []);

  const releaseCapture = useCallback(() => {
    clearInterval(timerRef.current);
    const capture = captureRef.current;
    captureRef.current = null;
    capture?.display?.getTracks().forEach(track => track.stop());
    capture?.mic?.getTracks().forEach(track => track.stop());
    capture?.mixer?.close().catch(() => {});
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    stopAudioVisualization();
    stopCompositing();
    stopWebcam();
    setIsRecording(false);
    setIsPaused(false);
    setCountdownActive(false);
  }, [stopAudioVisualization, stopCompositing, stopWebcam]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    releaseCapture();
  }, [releaseCapture]);

  useEffect(() => () => {
    const recorder = mediaRecorderRef.current;
    if (recorder) recorder.onstop = null;
    stopRecording();
  }, [stopRecording]);

  // Start countdown before recording
  const startCountdown = useCallback(() => {
    return new Promise((resolve) => {
      setCountdownActive(true);
      setCountdown(3);
      
      let count = 3;
      const interval = setInterval(() => {
        count--;
        setCountdown(count);
        
        if (count === 0) {
          clearInterval(interval);
          setCountdownActive(false);
          resolve();
        }
      }, 1000);
    });
  }, []);

  // Start recording
  const startRecording = useCallback(async (options = {}) => {
    const {
      includeAudio = true,
      includeSystemAudio = true,
      captureMode = "screen", // "screen" | "window" | "tab"
      quality = "high", // "low" | "medium" | "high"
      showCountdown = true,
      includeWebcam = false
    } = options;

    if (captureRef.current || mediaRecorderRef.current) return;
    const capture = {};
    captureRef.current = capture;
    try {
      setRecordingError(null);
      setIsPreviewOpen(false);
      setRecordedBlob(null);
      chunksRef.current = [];

      // Quality presets
      const qualityPresets = {
        low: { videoBitsPerSecond: 1000000, width: 1280, height: 720 },
        medium: { videoBitsPerSecond: 2500000, width: 1920, height: 1080 },
        high: { videoBitsPerSecond: 5000000, width: 1920, height: 1080 }
      };

      const preset = qualityPresets[quality];

      // Get display media with options that ALLOW current tab capture
      // Key options:
      // - selfBrowserSurface: "include" - Shows the current tab in the picker
      // - preferCurrentTab: true - Preselects the current tab
      // - surfaceSwitching: "include" - Allows switching during recording
      const displayMediaOptions = {
        video: {
          cursor: "always",
          displaySurface: captureMode === "tab" ? "browser" : captureMode,
          width: { ideal: preset.width },
          height: { ideal: preset.height },
          frameRate: { ideal: 30, max: 60 }
        },
        audio: includeSystemAudio,
        // These options allow capturing the CURRENT tab (CodePlay)
        preferCurrentTab: captureMode === "tab",
        selfBrowserSurface: "include", // CRITICAL: Shows current tab in picker
        systemAudio: includeSystemAudio ? "include" : "exclude",
        surfaceSwitching: "include",
        monitorTypeSurfaces: captureMode === "screen" ? "include" : "exclude"
      };

      const displayStream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);

      if (captureRef.current !== capture) {
        displayStream.getTracks().forEach(track => track.stop());
        return;
      }
      capture.display = displayStream;
      const displayTrack = displayStream.getVideoTracks()[0];
      displayTrack.onended = stopRecording;
      const displaySettings = displayTrack?.getSettings ? displayTrack.getSettings() : {};
      const compositeWidth = displaySettings.width || preset.width;
      const compositeHeight = displaySettings.height || preset.height;

      // Get webcam stream if enabled
      let activeWebcamStream = webcamStream;
      if (includeWebcam && !webcamStream) {
        activeWebcamStream = await startWebcam();
        if (captureRef.current !== capture) return;
      }

      // Determine video stream (composite if webcam, otherwise just screen)
      let videoStream = displayStream;
      
      if (includeWebcam && activeWebcamStream) {
        // Composite screen + webcam
        const compositeStream = startCompositing(
          displayStream, 
          activeWebcamStream, 
          compositeWidth, 
          compositeHeight
        );
        videoStream = compositeStream;
      }

      // Combine with microphone if requested
      let combinedStream = videoStream;

      if (includeAudio) {
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true
            }
          });

          if (captureRef.current !== capture) {
            audioStream.getTracks().forEach(track => track.stop());
            return;
          }
          capture.mic = audioStream;
          const audioContext = new AudioContext();
          capture.mixer = audioContext;
          const destination = audioContext.createMediaStreamDestination();

          // Add microphone
          const micSource = audioContext.createMediaStreamSource(audioStream);
          const micGain = audioContext.createGain();
          micGain.gain.value = 1.0;
          micSource.connect(micGain);
          micGain.connect(destination);

          // Add system audio if available
          if (includeSystemAudio && displayStream.getAudioTracks().length > 0) {
            const systemSource = audioContext.createMediaStreamSource(
              new MediaStream(displayStream.getAudioTracks())
            );
            const systemGain = audioContext.createGain();
            systemGain.gain.value = 0.8;
            systemSource.connect(systemGain);
            systemGain.connect(destination);
          }

          // Combine video tracks with mixed audio
          combinedStream = new MediaStream([
            ...videoStream.getVideoTracks(),
            ...destination.stream.getAudioTracks()
          ]);

          // Start audio visualization
          startAudioVisualization(audioStream);

        } catch (audioError) {
          if (captureRef.current !== capture) return;
          capture.mic?.getTracks().forEach(track => track.stop());
          console.warn("Could not get microphone access:", audioError);
          // Continue without microphone
        }
      }

      streamRef.current = combinedStream;

      // Show countdown
      if (showCountdown) {
        await startCountdown();
        if (captureRef.current !== capture) return;
      }

      // Create MediaRecorder
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
        ? "video/webm;codecs=vp8"
        : "video/webm";

      mediaRecorderRef.current = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: preset.videoBitsPerSecond
      });

      mediaRecorderRef.current.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mediaRecorderRef.current.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        
        mediaRecorderRef.current = null;
        if (captureRef.current === capture) releaseCapture();
        setRecordedBlob(blob);
        setIsPreviewOpen(true);
      };

      mediaRecorderRef.current.onerror = (e) => {
        setRecordingError(e.error?.message || "Recording failed");
        stopRecording();
      };

      // Start recording
      mediaRecorderRef.current.start(1000); // Capture in 1s chunks
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (error) {
      if (captureRef.current !== capture) return;
      mediaRecorderRef.current = null;
      releaseCapture();
      console.error("Recording error:", error);
      setRecordingError(error.message || "Failed to start recording");
      setIsRecording(false);
    }
  }, [startCountdown, startAudioVisualization, webcamStream, startWebcam, startCompositing, stopRecording, releaseCapture]);

  // Pause recording
  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording && !isPaused) {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      clearInterval(timerRef.current);
    }
  }, [isRecording, isPaused]);

  // Resume recording
  const resumeRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording && isPaused) {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    }
  }, [isRecording, isPaused]);

  // Download recording
  const downloadRecording = useCallback((filename = "codeplay-recording") => {
    if (!recordedBlob) return;

    const url = URL.createObjectURL(recordedBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}-${new Date().toISOString().slice(0, 10)}.webm`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [recordedBlob]);

  // Discard recording
  const discardRecording = useCallback(() => {
    setRecordedBlob(null);
    setIsPreviewOpen(false);
    setRecordingTime(0);
    chunksRef.current = [];
  }, []);

  // Format time display
  const formatTime = useCallback((seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }, []);

  return {
    // State
    isRecording,
    isPaused,
    recordingTime,
    formattedTime: formatTime(recordingTime),
    recordedBlob,
    recordingError,
    audioLevel,
    isPreviewOpen,
    countdownActive,
    countdown,
    
    // Webcam state
    webcamEnabled,
    webcamStream,
    webcamPosition,

    // Actions
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    downloadRecording,
    discardRecording,
    setIsPreviewOpen,
    
    // Webcam actions
    toggleWebcam,
    startWebcam,
    stopWebcam,
    setWebcamPosition
  };
}

export default useScreenRecording;
