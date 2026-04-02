/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, Component, ErrorInfo, ReactNode } from 'react';
import { Camera, RefreshCw, Grid3X3, Trophy, Image as ImageIcon, Play, X, MousePointer2, Hand, Sparkles, Loader2, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import confetti from 'canvas-confetti';
import { Hands, Results } from '@mediapipe/hands';
import { Camera as MediaPipeCamera } from '@mediapipe/camera_utils';
import { GoogleGenAI } from "@google/genai";

const GRID_SIZES = [3, 4, 5];

// Error Boundary Component
interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, error: null };
  public props: ErrorBoundaryProps;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.props = props;
  }

  public static getDerivedStateFromError(error: any): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-6">
            <AlertCircle size={32} />
          </div>
          <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
          <p className="text-gray-500 mb-8 max-w-md">
            {this.state.error?.message || "An unexpected error occurred. Please try refreshing the page."}
          </p>
          <button 
            onClick={() => window.location.reload()}
            className="px-8 py-3 bg-black text-white rounded-2xl font-bold shadow-lg hover:scale-105 transition-all"
          >
            Refresh Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <Game />
    </ErrorBoundary>
  );
}

function Game() {
  const [gridSize, setGridSize] = useState(3);
  const [tiles, setTiles] = useState<number[]>([]);
  const [image, setImage] = useState<string | null>(null);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isWon, setIsWon] = useState(false);
  const [moves, setMoves] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [controlMode, setControlMode] = useState<'mouse' | 'hand'>('mouse');
  const [handCursor, setHandCursor] = useState<{ x: number, y: number } | null>(null);
  const [isPinching, setIsPinching] = useState(false);
  const [landmarkName, setLandmarkName] = useState('');
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [story, setStory] = useState<string | null>(null);
  const [imageDescription, setImageDescription] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const handsRef = useRef<Hands | null>(null);
  const cameraRef = useRef<MediaPipeCamera | null>(null);
  const lastPinchRef = useRef<number>(0);

  // Initialize puzzle
  const initPuzzle = useCallback((size: number) => {
    const newTiles = Array.from({ length: size * size }, (_, i) => i);
    setTiles(shuffle(newTiles, size));
    setMoves(0);
    setIsWon(false);
    setStartTime(null);
    setElapsedTime(0);
  }, []);

  useEffect(() => {
    initPuzzle(gridSize);
    loadFromDB();
  }, [gridSize, initPuzzle]);

  // SQLite Integration
  const saveToDB = async (imageData: string) => {
    try {
      await fetch('/api/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: imageData })
      });
    } catch (err) {
      console.error("Failed to save to SQLite:", err);
    }
  };

  const loadFromDB = async () => {
    try {
      const res = await fetch('/api/image');
      if (res.ok) {
        const { data } = await res.json();
        setImage(data);
      }
    } catch (err) {
      console.error("Failed to load from SQLite:", err);
    }
  };

  // Timer logic
  useEffect(() => {
    if (startTime && !isWon) {
      timerRef.current = setInterval(() => {
        setElapsedTime(Math.floor((Date.now() - startTime) / 1000));
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current!);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [startTime, isWon]);

  // Hand Tracking Logic
  useEffect(() => {
    if (controlMode === 'hand') {
      const hands = new Hands({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });

      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });

      hands.onResults((results: Results) => {
        if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
          const landmarks = results.multiHandLandmarks[0];
          const indexFinger = landmarks[8];
          const thumb = landmarks[4];

          // Map hand coordinates to screen
          setHandCursor({
            x: (1 - indexFinger.x) * window.innerWidth,
            y: indexFinger.y * window.innerHeight,
          });

          // Detect Pinch (Distance between thumb and index finger)
          const distance = Math.sqrt(
            Math.pow(indexFinger.x - thumb.x, 2) +
            Math.pow(indexFinger.y - thumb.y, 2)
          );

          if (distance < 0.05) {
            if (!isPinching && Date.now() - lastPinchRef.current > 500) {
              setIsPinching(true);
              lastPinchRef.current = Date.now();
              triggerHandClick(1 - indexFinger.x, indexFinger.y);
            }
          } else {
            setIsPinching(false);
          }
        } else {
          setHandCursor(null);
        }
      });

      handsRef.current = hands;

      if (videoRef.current) {
        const camera = new MediaPipeCamera(videoRef.current, {
          onFrame: async () => {
            if (handsRef.current && videoRef.current) {
              await handsRef.current.send({ image: videoRef.current });
            }
          },
          width: 640,
          height: 480,
        });
        camera.start();
        cameraRef.current = camera;
      }
    } else {
      if (cameraRef.current) cameraRef.current.stop();
      if (handsRef.current) handsRef.current.close();
      setHandCursor(null);
    }

    return () => {
      if (cameraRef.current) cameraRef.current.stop();
      if (handsRef.current) handsRef.current.close();
    };
  }, [controlMode]);

  const triggerHandClick = (x: number, y: number) => {
    const element = document.elementFromPoint(x * window.innerWidth, y * window.innerHeight);
    if (element instanceof HTMLButtonElement) {
      element.click();
    }
  };

  // Shuffle logic (ensuring solvability)
  const shuffle = (array: number[], size: number) => {
    let shuffled = [...array];
    do {
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
    } while (!isSolvable(shuffled, size) || isSolved(shuffled));
    return shuffled;
  };

  const isSolvable = (puzzle: number[], size: number) => {
    let inversions = 0;
    const emptyIndex = puzzle.indexOf(puzzle.length - 1);
    const emptyRowFromBottom = size - Math.floor(emptyIndex / size);

    for (let i = 0; i < puzzle.length - 1; i++) {
      for (let j = i + 1; j < puzzle.length; j++) {
        if (puzzle[i] !== puzzle.length - 1 && puzzle[j] !== puzzle.length - 1 && puzzle[i] > puzzle[j]) {
          inversions++;
        }
      }
    }

    if (size % 2 !== 0) {
      return inversions % 2 === 0;
    } else {
      return (inversions + emptyRowFromBottom) % 2 !== 0;
    }
  };

  const isSolved = (puzzle: number[]) => {
    return puzzle.every((tile, index) => tile === index);
  };

  // AI Image Generation
  const generateAIImage = async () => {
    if (!landmarkName.trim()) return;
    setIsGeneratingImage(true);
    setStory(null);
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("Gemini API Key is missing. Please configure it in the Secrets panel.");
      
      const aiInstance = new GoogleGenAI({ apiKey });
      const response = await aiInstance.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              text: `A high-quality, vibrant, and detailed square image of the landmark: ${landmarkName}. Cinematic lighting, beautiful composition.`,
            },
          ],
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          const base64Data = part.inlineData.data;
          const imageUrl = `data:image/png;base64,${base64Data}`;
          setImage(imageUrl);
          setImageDescription(landmarkName);
          saveToDB(imageUrl);
          initPuzzle(gridSize);
          break;
        }
      }
    } catch (err: any) {
      console.error("Error generating AI image:", err);
      const errorMessage = typeof err === 'object' ? JSON.stringify(err) : String(err);
      console.error("Detailed error:", errorMessage);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // AI Story Generation
  const generateStory = async () => {
    if (!image && !imageDescription) return;
    setIsGeneratingStory(true);
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("Gemini API Key is missing.");

      const aiInstance = new GoogleGenAI({ apiKey });
      const prompt = imageDescription 
        ? `Write a very short, engaging, and magical story (max 3 sentences) about the landmark: ${imageDescription}.`
        : "Write a very short, fun, and mysterious story (max 3 sentences) about this puzzle image.";

      const response = await aiInstance.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: prompt,
      });

      setStory(response.text || "A mysterious tale unfolds...");
    } catch (err: any) {
      console.error("Error generating story:", err);
      setStory("The legend of this image remains a mystery...");
    } finally {
      setIsGeneratingStory(false);
    }
  };

  // Move logic
  const handleTileClick = (index: number) => {
    if (isWon) return;

    const emptyIndex = tiles.indexOf(tiles.length - 1);
    const row = Math.floor(index / gridSize);
    const col = index % gridSize;
    const emptyRow = Math.floor(emptyIndex / gridSize);
    const emptyCol = emptyIndex % gridSize;

    const isAdjacent = 
      (Math.abs(row - emptyRow) === 1 && col === emptyCol) ||
      (Math.abs(col - emptyCol) === 1 && row === emptyRow);

    if (isAdjacent) {
      const newTiles = [...tiles];
      [newTiles[index], newTiles[emptyIndex]] = [newTiles[emptyIndex], newTiles[index]];
      setTiles(newTiles);
      setMoves(m => m + 1);
      if (!startTime) setStartTime(Date.now());

      if (isSolved(newTiles)) {
        setIsWon(true);
        generateStory(); // Trigger story generation on win
        confetti({
          particleCount: 150,
          spread: 70,
          origin: { y: 0.6 }
        });
      }
    }
  };

  // Camera logic
  const startCamera = async () => {
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'user', aspectRatio: 1 } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      setIsCameraOpen(false);
    }
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const size = Math.min(video.videoWidth, video.videoHeight);
      canvas.width = 600;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(
          video,
          (video.videoWidth - size) / 2,
          (video.videoHeight - size) / 2,
          size,
          size,
          0,
          0,
          600,
          600
        );
        const dataUrl = canvas.toDataURL('image/jpeg');
        setImage(dataUrl);
        saveToDB(dataUrl);
        stopCamera();
        initPuzzle(gridSize);
      }
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsCameraOpen(false);
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#1a1a1a] font-sans selection:bg-orange-100 overflow-hidden">
      {/* Hand Tracking Video (Hidden) */}
      <video ref={videoRef} className="hidden" />

      {/* Hand Cursor */}
      {controlMode === 'hand' && handCursor && (
        <motion.div 
          animate={{ x: handCursor.x, y: handCursor.y }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          className={`fixed w-10 h-10 z-[200] rounded-full border-4 pointer-events-none flex items-center justify-center ${
            isPinching ? 'bg-orange-500 border-white scale-125' : 'bg-white/20 border-orange-500'
          }`}
        >
          <div className={`w-2 h-2 rounded-full ${isPinching ? 'bg-white' : 'bg-orange-500'}`} />
        </motion.div>
      )}

      <header className="fixed top-0 left-0 right-0 z-50 bg-white/80 backdrop-blur-md border-b border-black/5 px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-orange-500 rounded-xl flex items-center justify-center text-white shadow-lg shadow-orange-200">
            <Grid3X3 size={24} />
          </div>
          <h1 className="text-xl font-bold tracking-tight italic serif">Snap & Slide AI</h1>
        </div>
        
        <div className="flex items-center gap-4">
          {/* Control Mode Toggle */}
          <div className="bg-black/5 p-1 rounded-xl flex gap-1">
            <button
              onClick={() => setControlMode('mouse')}
              className={`p-2 rounded-lg transition-all ${controlMode === 'mouse' ? 'bg-white shadow-sm text-orange-500' : 'text-black/40 hover:text-black/60'}`}
              title="Mouse Control"
            >
              <MousePointer2 size={18} />
            </button>
            <button
              onClick={() => setControlMode('hand')}
              className={`p-2 rounded-lg transition-all ${controlMode === 'hand' ? 'bg-white shadow-sm text-orange-500' : 'text-black/40 hover:text-black/60'}`}
              title="AI Hand Control"
            >
              <Hand size={18} />
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-6 text-sm font-medium text-black/40 uppercase tracking-widest">
            <div className="flex flex-col items-end">
              <span className="text-[10px]">Moves</span>
              <span className="text-black font-mono text-lg leading-none">{moves}</span>
            </div>
            <div className="flex flex-col items-end">
              <span className="text-[10px]">Time</span>
              <span className="text-black font-mono text-lg leading-none">{formatTime(elapsedTime)}</span>
            </div>
          </div>
          
          <button 
            onClick={() => initPuzzle(gridSize)}
            className="p-2 hover:bg-black/5 rounded-full transition-colors"
            title="Reset Puzzle"
          >
            <RefreshCw size={20} />
          </button>
        </div>
      </header>

      <main className="pt-32 pb-20 px-6 max-w-4xl mx-auto flex flex-col items-center">
        {/* AI Instructions */}
        {controlMode === 'hand' && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8 p-4 bg-orange-50 border border-orange-100 rounded-2xl text-center"
          >
            <p className="text-orange-800 text-sm font-medium">
              <span className="font-bold">AI Active:</span> Use your index finger to point and <span className="font-bold">pinch</span> (thumb + index) to slide tiles!
            </p>
          </motion.div>
        )}

        {/* Game Controls */}
        <div className="w-full mb-12 flex flex-col items-center gap-6">
          <div className="flex flex-wrap justify-center gap-4">
            <div className="bg-white p-1 rounded-2xl border border-black/5 shadow-sm flex gap-1">
              {GRID_SIZES.map(size => (
                <button
                  key={size}
                  onClick={() => setGridSize(size)}
                  className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                    gridSize === size 
                      ? 'bg-black text-white shadow-md' 
                      : 'hover:bg-black/5 text-black/60'
                  }`}
                >
                  {size}x{size}
                </button>
              ))}
            </div>

            <button
              onClick={startCamera}
              className="flex items-center gap-2 px-6 py-3 bg-white border border-black/5 rounded-2xl font-bold shadow-sm hover:shadow-md transition-all active:scale-95"
            >
              <Camera size={20} className="text-orange-500" />
              <span>Capture Photo</span>
            </button>

            {image && (
              <button
                onClick={() => {
                  setImage(null);
                  setImageDescription(null);
                  setStory(null);
                  fetch('/api/image', { method: 'POST', body: JSON.stringify({ data: '' }), headers: { 'Content-Type': 'application/json' } });
                }}
                className="flex items-center gap-2 px-6 py-3 bg-white border border-black/5 rounded-2xl font-bold shadow-sm hover:shadow-md transition-all active:scale-95"
              >
                <ImageIcon size={20} className="text-blue-500" />
                <span>Clear Image</span>
              </button>
            )}
          </div>

          {/* AI Landmark Generation */}
          <div className="w-full max-w-md flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={landmarkName}
                onChange={(e) => setLandmarkName(e.target.value)}
                placeholder="Enter a landmark (e.g. Eiffel Tower)"
                className="w-full px-6 py-3 bg-white border border-black/5 rounded-2xl font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-orange-500/20 transition-all"
                onKeyDown={(e) => e.key === 'Enter' && generateAIImage()}
              />
              <Sparkles size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-orange-400 pointer-events-none" />
            </div>
            <button
              onClick={generateAIImage}
              disabled={isGeneratingImage || !landmarkName.trim()}
              className="px-6 py-3 bg-black text-white rounded-2xl font-bold shadow-lg hover:scale-105 active:scale-95 transition-all disabled:opacity-50 disabled:scale-100 flex items-center gap-2"
            >
              {isGeneratingImage ? <Loader2 size={20} className="animate-spin" /> : <Sparkles size={20} />}
              <span className="hidden sm:inline">Generate</span>
            </button>
          </div>
        </div>

        {/* Puzzle Board */}
        <div className="relative group">
          <div 
            className="grid gap-2 bg-black/5 p-2 rounded-3xl shadow-inner overflow-hidden"
            style={{
              gridTemplateColumns: `repeat(${gridSize}, 1fr)`,
              width: 'min(90vw, 500px)',
              height: 'min(90vw, 500px)',
            }}
          >
            <AnimatePresence mode="popLayout">
              {tiles.map((tile, index) => {
                const isEmpty = tile === gridSize * gridSize - 1;
                const originalRow = Math.floor(tile / gridSize);
                const originalCol = tile % gridSize;
                
                return (
                  <motion.button
                    layout
                    key={tile}
                    onClick={() => handleTileClick(index)}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ type: "spring", stiffness: 300, damping: 25 }}
                    className={`relative rounded-2xl overflow-hidden transition-shadow ${
                      isEmpty ? 'opacity-0 pointer-events-none' : 'shadow-md hover:shadow-xl hover:z-10 active:scale-95'
                    }`}
                  >
                    {image ? (
                      <div 
                        className="w-full h-full bg-cover bg-no-repeat"
                        style={{
                          backgroundImage: `url(${image})`,
                          backgroundSize: `${gridSize * 100}%`,
                          backgroundPosition: `${(originalCol / (gridSize - 1)) * 100}% ${(originalRow / (gridSize - 1)) * 100}%`
                        }}
                      />
                    ) : (
                      <div className="w-full h-full bg-white flex items-center justify-center text-2xl font-black text-black/20">
                        {tile + 1}
                      </div>
                    )}
                    
                    {/* Number Overlay for Image Mode */}
                    {image && !isEmpty && (
                      <div className="absolute top-2 left-2 w-6 h-6 bg-black/20 backdrop-blur-md rounded-lg flex items-center justify-center text-[10px] font-bold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        {tile + 1}
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>

          {/* Win Overlay */}
          <AnimatePresence>
            {isWon && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="absolute inset-0 z-20 bg-white/95 backdrop-blur-xl rounded-3xl flex flex-col items-center justify-center p-8 text-center overflow-y-auto"
              >
                <div className="w-16 h-16 bg-orange-500 rounded-full flex items-center justify-center text-white mb-4 shadow-xl shadow-orange-200 shrink-0">
                  <Trophy size={32} />
                </div>
                <h2 className="text-3xl font-black mb-1 italic serif">Masterpiece!</h2>
                <p className="text-black/40 mb-4 font-medium text-sm">
                  Solved in {moves} moves • {formatTime(elapsedTime)}
                </p>

                {/* AI Story Section */}
                <div className="w-full max-w-sm mb-6 p-4 bg-orange-50/50 rounded-2xl border border-orange-100/50 relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-1 h-full bg-orange-500/20" />
                  {isGeneratingStory ? (
                    <div className="flex flex-col items-center gap-2 py-4">
                      <Loader2 size={24} className="animate-spin text-orange-500" />
                      <p className="text-xs font-bold text-orange-800 uppercase tracking-widest">Consulting the Oracle...</p>
                    </div>
                  ) : story ? (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-left"
                    >
                      <h3 className="text-[10px] font-black text-orange-800 uppercase tracking-[0.2em] mb-2 flex items-center gap-2">
                        <Sparkles size={10} /> The Legend
                      </h3>
                      <p className="text-sm text-orange-900/80 leading-relaxed font-medium italic">
                        "{story}"
                      </p>
                    </motion.div>
                  ) : null}
                </div>

                <button
                  onClick={() => initPuzzle(gridSize)}
                  className="px-10 py-4 bg-black text-white rounded-2xl font-bold shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3 shrink-0"
                >
                  <Play size={20} />
                  <span>Play Again</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Stats for Mobile */}
        <div className="sm:hidden mt-8 flex gap-12 text-sm font-medium text-black/40 uppercase tracking-widest">
          <div className="flex flex-col items-center">
            <span className="text-[10px]">Moves</span>
            <span className="text-black font-mono text-2xl leading-none">{moves}</span>
          </div>
          <div className="flex flex-col items-center">
            <span className="text-[10px]">Time</span>
            <span className="text-black font-mono text-2xl leading-none">{formatTime(elapsedTime)}</span>
          </div>
        </div>
      </main>

      {/* Camera Modal */}
      <AnimatePresence>
        {isCameraOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center p-6"
          >
            <div className="relative w-full max-w-md aspect-square rounded-3xl overflow-hidden bg-zinc-900 shadow-2xl">
              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 border-[40px] border-black/40 pointer-events-none">
                <div className="w-full h-full border-2 border-white/20 rounded-xl" />
              </div>
            </div>

            <div className="mt-12 flex items-center gap-8">
              <button 
                onClick={stopCamera}
                className="w-16 h-16 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20 transition-colors"
              >
                <X size={24} />
              </button>
              
              <button 
                onClick={capturePhoto}
                className="w-24 h-24 rounded-full bg-white p-1 shadow-2xl active:scale-90 transition-transform"
              >
                <div className="w-full h-full rounded-full border-4 border-black/5 flex items-center justify-center" />
              </button>

              <div className="w-16 h-16" /> {/* Spacer */}
            </div>
            
            <p className="mt-8 text-white/40 text-sm font-medium uppercase tracking-widest">
              Align your subject in the square
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <canvas ref={canvasRef} className="hidden" />
      
      <footer className="fixed bottom-0 left-0 right-0 py-6 text-center text-[10px] text-black/20 font-bold uppercase tracking-[0.2em] pointer-events-none">
        Built with precision & passion
      </footer>
    </div>
  );
}
