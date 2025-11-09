import React, { useState, useEffect, useCallback, useMemo } from 'react';

// --- CONSTANTS AND CONFIGURATION ---

const GRID_SIZE = 10;
const NODE_SIZE = 40; // Size of the node in pixels for SVG rendering
const EXITS = [
    { id: 'E1', row: GRID_SIZE - 1, col: 0 }, // Bottom-Left
    { id: 'E2', row: GRID_SIZE - 1, col: GRID_SIZE - 1 }, // Bottom-Right
];
const INITIAL_HAZARDS = [{ id: 'H1', row: 3, col: 3 }];
const INITIAL_PEOPLE = [
    { id: 'P1', name: 'John Doe', row: 1, col: 1, status: 'Evacuating', pathIndex: 0 },
    { id: 'P2', name: 'Jane Smith', row: 8, col: 5, status: 'Evacuating', pathIndex: 0 },
    { id: 'P3', name: 'Admin User', row: 0, col: 5, status: 'Stuck', pathIndex: 0 },
];
const SIMULATION_INTERVAL_MS = 1500; // Real-time update frequency

// --- UTILITIES & SIMULATED BACKEND SERVICES ---

/**
 * Converts row/col to a unique node ID string (e.g., "r0c1").
 */
const getNodeId = (row, col) => `r${row}c${col}`;

/**
 * Converts base64 to an ArrayBuffer.
 */
const base64ToArrayBuffer = (base64) => {
    const binaryString = window.atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
};

/**
 * Converts PCM data (from Gemini TTS) into a WAV Blob.
 */
const pcmToWav = (pcm16, sampleRate = 24000) => {
    const numChannels = 1;
    const bytesPerSample = 2; // 16-bit PCM
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const totalSize = pcm16.length * bytesPerSample;
    const wavSize = 36 + totalSize;

    const buffer = new ArrayBuffer(wavSize + 8);
    const view = new DataView(buffer);
    let offset = 0;

    // RIFF chunk
    view.setUint32(offset, 0x52494646, false); // "RIFF"
    offset += 4;
    view.setUint32(offset, wavSize, true); // size of file - 8
    offset += 4;
    view.setUint32(offset, 0x57415645, false); // "WAVE"
    offset += 4;

    // fmt chunk
    view.setUint32(offset, 0x666d7420, false); // "fmt "
    offset += 4;
    view.setUint32(offset, 16, true); // chunkSize (16 for PCM)
    offset += 4;
    view.setUint16(offset, 1, true); // wFormatTag (1 for PCM)
    offset += 2;
    view.setUint16(offset, numChannels, true); // nChannels
    offset += 2;
    view.setUint32(offset, sampleRate, true); // nSamplesPerSec
    offset += 4;
    view.setUint32(offset, byteRate, true); // nAvgBytesPerSec
    offset += 4;
    view.setUint16(offset, blockAlign, true); // nBlockAlign
    offset += 2;
    view.setUint16(offset, 16, true); // wBitsPerSample (16-bit)
    offset += 2;

    // data chunk
    view.setUint32(offset, 0x64617461, false); // "data"
    offset += 4;
    view.setUint32(offset, totalSize, true); // chunkDataSize
    offset += 4;

    // Write PCM data
    for (let i = 0; i < pcm16.length; i++) {
        view.setInt16(offset, pcm16[i], true);
        offset += bytesPerSample;
    }

    return new Blob([view], { type: 'audio/wav' });
};


/**
 * Dijkstra's Pathfinding Algorithm (Simulated Backend Logic)
 * Computes the safest, shortest path from a start node to the closest exit, avoiding hazards.
 */
const dijkstraPathfinding = (startNode, hazards) => {
    // 1. Initialize Graph/Distance Map
    const distances = {};
    const previousNodes = {};
    const unvisitedNodes = new Set();
    const hazardNodes = new Set(hazards.map(h => getNodeId(h.row, h.col)));

    for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
            const nodeId = getNodeId(r, c);
            distances[nodeId] = Infinity;
            previousNodes[nodeId] = null;
            unvisitedNodes.add(nodeId);
        }
    }

    // Set starting node distance
    const startId = getNodeId(startNode.row, startNode.col);
    distances[startId] = 0;

    // 2. Main Loop
    while (unvisitedNodes.size > 0) {
        // Find the unvisited node with the smallest distance
        let currentNodeId = null;
        let minDistance = Infinity;
        for (const nodeId of unvisitedNodes) {
            if (distances[nodeId] < minDistance) {
                minDistance = distances[nodeId];
                currentNodeId = nodeId;
            }
        }

        if (currentNodeId === null || minDistance === Infinity) {
            break; // All remaining nodes are unreachable
        }

        unvisitedNodes.delete(currentNodeId);

        // Check if current node is an exit
        const [_, r, c] = currentNodeId.match(/r(\d+)c(\d+)/).map(Number);
        const isExit = EXITS.some(exit => exit.row === r && exit.col === c);
        if (isExit) {
            // Found the shortest path to an exit. Reconstruct it.
            let path = [];
            let current = currentNodeId;
            while (current) {
                path.unshift(current);
                current = previousNodes[current];
            }
            return path;
        }

        // 3. Explore Neighbors
        const currentRow = r;
        const currentCol = c;
        const neighbors = [
            [currentRow + 1, currentCol], // Down
            [currentRow - 1, currentCol], // Up
            [currentRow, currentCol + 1], // Right
            [currentRow, currentCol - 1], // Left
        ];

        for (const [nextR, nextC] of neighbors) {
            if (nextR >= 0 && nextR < GRID_SIZE && nextC >= 0 && nextC < GRID_SIZE) {
                const neighborId = getNodeId(nextR, nextC);
                if (unvisitedNodes.has(neighborId)) {
                    // Cost is higher for hazardous nodes
                    const weight = hazardNodes.has(neighborId) ? Infinity : 1;

                    // If weight is infinity, we cannot pass through it
                    if (weight !== Infinity) {
                        const newDistance = distances[currentNodeId] + weight;
                        if (newDistance < distances[neighborId]) {
                            distances[neighborId] = newDistance;
                            previousNodes[neighborId] = currentNodeId;
                        }
                    }
                }
            }
        }
    }

    return []; // No path found
};

/**
 * Hook for fetching Text-to-Speech audio data using the Gemini API.
 * Returns the audioUrl, allowing the parent component to control playback after user interaction.
 */
const useTtsAlert = (ttsConfig) => {
    const [audioUrl, setAudioUrl] = useState(null);

    const speak = useCallback(async (text) => {
        const payload = {
            contents: [{
                parts: [{ text: text }]
            }],
            generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: ttsConfig
            },
            model: "gemini-2.5-flash-preview-tts"
        };
        const apiKey = "";
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`;

        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

            const result = await response.json();
            const part = result?.candidates?.[0]?.content?.parts?.[0];
            const audioData = part?.inlineData?.data;
            const mimeType = part?.inlineData?.mimeType;

            if (audioData && mimeType && mimeType.startsWith("audio/")) {
                // The mimeType for L16 PCM typically includes sample rate, e.g., 'audio/L16;rate=24000'
                const rateMatch = mimeType.match(/rate=(\d+)/);
                const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;

                const pcmData = base64ToArrayBuffer(audioData);
                const pcm16 = new Int16Array(pcmData);
                const wavBlob = pcmToWav(pcm16, sampleRate);
                const newAudioUrl = URL.createObjectURL(wavBlob);
                setAudioUrl(newAudioUrl);
            } else {
                console.error("TTS failed: No audio data received.");
            }
        } catch (error) {
            console.error("Error generating or fetching TTS audio:", error);
        }
    }, [ttsConfig]);

    // Removed the automatic playback useEffect to prevent browser errors.
    return { speak, audioUrl, setAudioUrl };
};

// --- REACT COMPONENTS ---

/**
 * Renders the main floorplan using SVG for visualization.
 */
const Floorplan = ({ hazards, people, routes }) => {
    const width = GRID_SIZE * NODE_SIZE;
    const height = GRID_SIZE * NODE_SIZE;

    // Helper to convert r/c to SVG coordinates
    const toCoord = (row, col) => ({
        x: col * NODE_SIZE + NODE_SIZE / 2,
        y: row * NODE_SIZE + NODE_SIZE / 2
    });

    // Determine unique nodes in active routes for visualization
    const activePathNodes = useMemo(() => {
        const nodes = new Set();
        routes.forEach(route => {
            route.pathNodes.forEach(nodeId => nodes.add(nodeId));
        });
        return nodes;
    }, [routes]);

    const Grid = useMemo(() => {
        const gridLines = [];
        // Horizontal lines
        for (let i = 0; i <= GRID_SIZE; i++) {
            gridLines.push(
                <line key={`h${i}`} x1={0} y1={i * NODE_SIZE} x2={width} y2={i * NODE_SIZE} stroke="#374151" strokeWidth="1" />
            );
        }
        // Vertical lines
        for (let i = 0; i <= GRID_SIZE; i++) {
            gridLines.push(
                <line key={`v${i}`} x1={i * NODE_SIZE} y1={0} x2={i * NODE_SIZE} y2={height} stroke="#374151" strokeWidth="1" />
            );
        }

        // Cell markers
        const cells = [];
        for (let r = 0; r < GRID_SIZE; r++) {
            for (let c = 0; c < GRID_SIZE; c++) {
                const nodeId = getNodeId(r, c);
                const isExit = EXITS.some(e => e.row === r && e.col === c);

                cells.push(
                    <rect
                        key={nodeId}
                        x={c * NODE_SIZE}
                        y={r * NODE_SIZE}
                        width={NODE_SIZE}
                        height={NODE_SIZE}
                        fill={isExit ? '#10B98130' : 'transparent'}
                        stroke="none"
                    />
                );

                if (isExit) {
                    const center = toCoord(r, c);
                    cells.push(
                        <text key={`exit-${nodeId}`} x={center.x} y={center.y + 5} textAnchor="middle" fill="#10B981" fontSize="12" fontWeight="bold">
                            EXIT
                        </text>
                    );
                }
            }
        }

        return [...gridLines, ...cells];
    }, [width, height]);

    return (
        <div className="bg-gray-800 p-4 rounded-lg shadow-xl">
            <h3 className="text-xl font-semibold mb-4 text-gray-100">Floorplan Visualization (10x10 Grid)</h3>
            <svg width={width} height={height} className="bg-gray-900 rounded-lg shadow-inner">
                {/* Grid and Exits */}
                {Grid}

                {/* 1. Safe Evacuation Routes (Green Lines) */}
                {routes.map(route => {
                    if (route.pathNodes.length < 2) return null;
                    return route.pathNodes.slice(0, -1).map((nodeId, index) => {
                        const nextNodeId = route.pathNodes[index + 1];
                        const [_, r1, c1] = nodeId.match(/r(\d+)c(\d+)/).map(Number);
                        const [__, r2, c2] = nextNodeId.match(/r(\d+)c(\d+)/).map(Number);

                        const start = toCoord(r1, c1);
                        const end = toCoord(r2, c2);

                        return (
                            <line
                                key={`${route.personId}-${index}`}
                                x1={start.x} y1={start.y} x2={end.x} y2={end.y}
                                stroke="#10B981"
                                strokeWidth="4"
                                strokeLinecap="round"
                                className="transition-all duration-300"
                            />
                        );
                    });
                })}

                {/* 2. Fire Zones (Red Heatmap) */}
                {hazards.map(h => (
                    <rect
                        key={h.id}
                        x={h.col * NODE_SIZE}
                        y={h.row * NODE_SIZE}
                        width={NODE_SIZE}
                        height={NODE_SIZE}
                        fill="#EF4444"
                        fillOpacity="0.7"
                        className="animate-pulse"
                    />
                ))}

                {/* 3. People Markers */}
                {people.map(p => {
                    const coord = toCoord(p.row, p.col);
                    const isStuck = p.status === 'Stuck';
                    const color = isStuck ? '#FBBF24' : '#3B82F6'; // Yellow for stuck, Blue for moving

                    return (
                        <g key={p.id} transform={`translate(${coord.x}, ${coord.y})`} className="transition-transform duration-1000 ease-in-out">
                            {/* Circle Marker */}
                            <circle r={NODE_SIZE / 4} fill={color} stroke="#000" strokeWidth="1" />

                            {/* Status Icon (SVG) - Man/Person icon */}
                            <svg x={-10} y={-10} width="20" height="20" viewBox="0 0 24 24" fill="white">
                                <path d="M12 2C10.9 2 10 2.9 10 4V7C10 7.55 10.45 8 11 8H13C13.55 8 14 7.55 14 7V4C14 2.9 13.1 2 12 2ZM9 22H15V20H9V22ZM11.5 13H12.5V19H11.5V13ZM12 8C10.34 8 9 9.34 9 11V12H15V11C15 9.34 13.66 8 12 8Z" />
                            </svg>

                            {/* Name Label */}
                            <text y={NODE_SIZE / 4 + 10} textAnchor="middle" fill="white" fontSize="10" fontWeight="medium">
                                {p.id} ({p.status})
                            </text>

                            {/* Alert for Stuck People */}
                            {isStuck && (
                                <text x={0} y={-NODE_SIZE / 4 - 5} textAnchor="middle" fill="#FBBF24" fontSize="12" fontWeight="bold" className="animate-bounce">
                                    !
                                </text>
                            )}
                        </g>
                    );
                })}
            </svg>
        </div>
    );
};

/**
 * Main application component. Manages state and simulation loop.
 */
const App = () => {
    // --- STATE MANAGEMENT (SIMULATED DB & WEB SOCKET) ---
    const [hazards, setHazards] = useState(INITIAL_HAZARDS);
    const [people, setPeople] = useState(INITIAL_PEOPLE);
    const [routes, setRoutes] = useState([]);
    const [alert, setAlert] = useState(null); // { message, type }
    const [isSimulating, setIsSimulating] = useState(true);
    const [isAudioEnabled, setIsAudioEnabled] = useState(false); // NEW: State to track user audio interaction

    // TTS Hook for alerts
    const ttsConfig = useMemo(() => ({
        voiceConfig: { prebuiltVoiceConfig: { voiceName: "Fenrir" } }
    }), []);
    // Update hook usage to get the necessary controls
    const { speak: triggerTts, audioUrl, setAudioUrl } = useTtsAlert(ttsConfig);

    // Simulated API: /api/status
    const getStatusSummary = useMemo(() => {
        const peopleRemaining = people.filter(p => p.row < GRID_SIZE - 1).length;
        const activeRoutes = routes.length;
        const stuckPeople = people.filter(p => p.status === 'Stuck').length;
        return { peopleRemaining, activeRoutes, hazardsCount: hazards.length, stuckPeople };
    }, [people, routes, hazards]);

    // Simulated API: /api/routes/active
    const recalculateRoutes = useCallback(() => {
        const newRoutes = people.map(p => {
            const startNode = { row: p.row, col: p.col };
            const pathNodes = dijkstraPathfinding(startNode, hazards);

            // If no path is found and they are not at an exit, mark as Stuck
            const isAtExit = EXITS.some(e => e.row === p.row && e.col === p.col);
            const newStatus = pathNodes.length > 0
                ? 'Evacuating'
                : isAtExit ? 'Safe' : 'Stuck';

            return {
                personId: p.id,
                pathNodes: pathNodes,
                status: newStatus,
                targetExit: pathNodes.length > 0 ? pathNodes[pathNodes.length - 1] : null,
            };
        }).filter(r => r.pathNodes.length > 0 || r.status === 'Stuck'); // Only show active/stuck people

        setRoutes(newRoutes);
    }, [people, hazards]);

    // --- EFFECT: INITIAL SETUP AND ROUTE CALCULATION ---
    useEffect(() => {
        recalculateRoutes();
    }, [recalculateRoutes]);

    // --- EFFECT: REAL-TIME SIMULATION LOOP (MOCK SOCKET.IO) ---
    useEffect(() => {
        if (!isSimulating) return;

        const interval = setInterval(() => {
            setPeople(currentPeople => {
                let updatedPeople = currentPeople.map(p => {
                    const currentRoute = routes.find(r => r.personId === p.id);

                    if (currentRoute && currentRoute.pathNodes.length > p.pathIndex + 1) {
                        // Move to the next node in the path
                        const nextNodeId = currentRoute.pathNodes[p.pathIndex + 1];
                        const [_, r, c] = nextNodeId.match(/r(\d+)c(\d+)/).map(Number);

                        return {
                            ...p,
                            row: r,
                            col: c,
                            pathIndex: p.pathIndex + 1,
                            status: 'Evacuating'
                        };
                    } else if (currentRoute && currentRoute.status === 'Stuck' && p.status !== 'Stuck') {
                        // Path blocked, status updated by recalculateRoutes
                        return { ...p, status: 'Stuck' };
                    } else if (currentRoute && currentRoute.pathNodes.length === p.pathIndex + 1) {
                         // Arrived at destination/exit
                         const isAtExit = EXITS.some(e => e.row === p.row && e.col === p.col);
                         if (isAtExit && p.status !== 'Safe') {
                            return { ...p, status: 'Safe', pathIndex: p.pathIndex + 1 };
                         }
                    }

                    return p; // No change
                });

                // Filter out people who are safe and off-screen (for cleanup)
                updatedPeople = updatedPeople.filter(p => p.status !== 'Safe' || p.pathIndex < 100);

                // Re-calculate routes on every person movement (simulating real-time updates)
                recalculateRoutes();

                return updatedPeople;
            });

            // Simulate random hazard events and trigger alerts
            const isFireDetected = Math.random() < 0.1 && hazards.length < 5;
            if (isFireDetected) {
                const newHazard = {
                    id: 'H' + (hazards.length + 1),
                    row: Math.floor(Math.random() * (GRID_SIZE - 2)), // Avoid corners and exits
                    col: Math.floor(Math.random() * (GRID_SIZE - 2)),
                };
                setHazards(prev => {
                    // Only add if not already present
                    if (!prev.some(h => h.row === newHazard.row && h.col === newHazard.col)) {
                        const newHazardsList = [...prev, newHazard];
                        setAlert({
                            message: `NEW HAZARD DETECTED! Fire detected at location row ${newHazard.row}, column ${newHazard.col}. Evacuation routes are being re-optimized.`,
                            type: 'error'
                        });
                        return newHazardsList;
                    }
                    return prev;
                });
            }

            // Remove alerts after a few seconds
            if (alert) {
                setTimeout(() => setAlert(null), 5000);
            }

        }, SIMULATION_INTERVAL_MS);

        return () => clearInterval(interval);
    }, [isSimulating, hazards, routes, alert, recalculateRoutes]);

    // --- EFFECT: TTS Generation Trigger ---
    useEffect(() => {
        if (alert && alert.type === 'error') {
            // Trigger generation (fetches URL), playback is handled in the next effect
            triggerTts(alert.message);
        }
    }, [alert, triggerTts]);

    // --- EFFECT: TTS Playback (Interaction Fix) ---
    useEffect(() => {
        if (isAudioEnabled && audioUrl) {
            // Play audio only if the user has enabled it AND the URL is ready
            console.log("Attempting automatic audio playback...");
            const audio = new Audio(audioUrl);

            audio.play().catch(e => {
                // Log the failure, although the primary cause should now be fixed by user interaction
                console.error("Audio playback failed (check user interaction status):", e);
            }).finally(() => {
                // Clean up the object URL and state after playback attempt
                setTimeout(() => {
                    URL.revokeObjectURL(audioUrl);
                    setAudioUrl(null);
                }, 100);
            });
        }
    }, [isAudioEnabled, audioUrl, setAudioUrl]);


    // --- HANDLERS ---

    const handleClearHazards = () => {
        setHazards([]);
        setAlert({ message: "All fire hazards cleared. Routes optimized to shortest paths.", type: 'success' });
    };

    const handleResetSimulation = () => {
        setHazards(INITIAL_HAZARDS);
        setPeople(INITIAL_PEOPLE);
        setRoutes([]);
        setAlert(null);
        setIsSimulating(true);
        setIsAudioEnabled(false); // Reset audio state
        // Recalculate will run via useEffect dependency
    };

    const toggleSimulation = () => setIsSimulating(prev => !prev);

    // NEW HANDLER: For user interaction to enable audio
    const handleEnableAudio = () => {
        setIsAudioEnabled(true);
        setAlert({ message: "Audio alerts enabled. Critical messages will now play automatically.", type: 'success' });
    };

    // --- RENDER ---

    const peopleRemaining = getStatusSummary.peopleRemaining;
    const safestExitRouteId = routes.length > 0 && routes[0].targetExit ? routes[0].targetExit.match(/r(\d+)c(\d+)/)[0] : 'N/A';
    const stuckPeople = getStatusSummary.stuckPeople;

    return (
        <div className="min-h-screen bg-gray-900 text-gray-100 p-8 font-sans">
            <header className="mb-8 border-b border-gray-700 pb-4">
                <h1 className="text-4xl font-extrabold text-white flex items-center">
                    <svg className="w-8 h-8 mr-3 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
                    </svg>
                    Edge Vision Evacuation
                </h1>
                <p className="text-gray-400 mt-1">Real-time hazard and pathfinding dashboard.</p>
            </header>

            {/* Global Alert Notification */}
            {alert && (
                <div className={`p-4 mb-6 rounded-lg shadow-lg ${alert.type === 'error' ? 'bg-red-700' : 'bg-green-700'} text-white font-bold transition-all duration-300`}>
                    <div className="flex justify-between items-center">
                        <span className="flex items-center">
                            {alert.type === 'error' ? (
                                <svg className="w-6 h-6 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.3 16c-.77 1.333.192 3 1.732 3z"></path></svg>
                            ) : (
                                <svg className="w-6 h-6 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
                            )}
                            {alert.message}
                        </span>
                        <button onClick={() => setAlert(null)} className="ml-4 text-sm font-medium opacity-70 hover:opacity-100">
                            Dismiss
                        </button>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* --- DASHBOARD SUMMARY --- */}
                <div className="lg:col-span-1 space-y-6">
                    <div className="bg-gray-800 p-6 rounded-lg shadow-xl border border-gray-700">
                        <h2 className="text-2xl font-bold mb-4 text-green-400">Current Status Summary</h2>
                        <div className="space-y-4">
                            <StatCard
                                title="People Remaining"
                                value={peopleRemaining}
                                color={peopleRemaining > 0 ? 'text-yellow-400' : 'text-green-500'}
                                icon="👥"
                            />
                            <StatCard
                                title="Active Fire Hazards"
                                value={getStatusSummary.hazardsCount}
                                color={getStatusSummary.hazardsCount > 0 ? 'text-red-500' : 'text-green-500'}
                                icon="🔥"
                            />
                             <StatCard
                                title="People Stuck (No Safe Route)"
                                value={stuckPeople}
                                color={stuckPeople > 0 ? 'text-red-500' : 'text-green-500'}
                                icon="⚠️"
                            />
                            <StatCard
                                title="Suggested Exit Route (Closest)"
                                value={safestExitRouteId}
                                color="text-green-400"
                                icon="➡️"
                            />
                        </div>
                    </div>

                    {/* --- PERSONS LIST --- */}
                    <div className="bg-gray-800 p-6 rounded-lg shadow-xl border border-gray-700">
                        <h2 className="text-2xl font-bold mb-4 text-blue-400">Persons Tracking ({people.length})</h2>
                        <div className="max-h-60 overflow-y-auto space-y-2 pr-2">
                            {people.map(p => {
                                const route = routes.find(r => r.personId === p.id);
                                const statusColor = p.status === 'Stuck' ? 'text-red-500' : p.status === 'Safe' ? 'text-green-500' : 'text-yellow-400';

                                return (
                                    <div key={p.id} className="p-3 bg-gray-700 rounded-md flex justify-between items-center text-sm">
                                        <div>
                                            <p className="font-semibold text-gray-100">{p.name}</p>
                                            <p className="text-xs text-gray-400">Loc: {getNodeId(p.row, p.col)}</p>
                                        </div>
                                        <p className={`font-bold ${statusColor}`}>{p.status}</p>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* --- CONTROLS --- */}
                    <div className="bg-gray-800 p-6 rounded-lg shadow-xl border border-gray-700 space-y-3">
                        <h2 className="text-2xl font-bold mb-4 text-gray-300">Simulation Controls</h2>

                        {/* Audio Enable Button (Fixes Playback Error) */}
                        {!isAudioEnabled ? (
                            <button
                                onClick={handleEnableAudio}
                                className="w-full py-2 bg-purple-600 hover:bg-purple-700 rounded-lg font-bold transition-colors text-white"
                            >
                                🔊 Enable Audio Alerts (Click to fix playback)
                            </button>
                        ) : (
                            <div className="w-full py-2 px-4 text-center rounded-lg font-bold text-sm bg-gray-700 text-green-400 border border-green-500">
                                Audio Alerts Enabled
                            </div>
                        )}

                         <button
                            onClick={toggleSimulation}
                            className={`w-full py-2 rounded-lg font-bold transition-colors ${isSimulating ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'}`}
                        >
                            {isSimulating ? 'PAUSE SIMULATION' : 'RESUME SIMULATION'}
                        </button>
                        <button
                            onClick={handleClearHazards}
                            className="w-full py-2 bg-yellow-600 hover:bg-yellow-700 rounded-lg font-bold transition-colors"
                        >
                            Clear All Hazards
                        </button>
                        <button
                            onClick={handleResetSimulation}
                            className="w-full py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition-colors"
                        >
                            Reset Simulation
                        </button>
                    </div>

                </div>

                {/* --- FLOORPLAN VISUALIZATION --- */}
                <div className="lg:col-span-2">
                    <Floorplan hazards={hazards} people={people} routes={routes} />
                </div>
            </div>

            <footer className="mt-8 pt-4 border-t border-gray-700 text-center text-sm text-gray-500">
                <p>Edge Vision Evacuation System Simulation. Backend logic (Dijkstra's Pathfinding, DB, and Real-time updates) is simulated using React State and Timers.</p>
            </footer>
        </div>
    );
};

// Simple reusable component for stats cards
const StatCard = ({ title, value, color, icon }) => (
    <div className="flex justify-between items-center p-3 bg-gray-700 rounded-md shadow-md">
        <p className="text-gray-300 font-medium">{icon} {title}</p>
        <p className={`text-2xl font-extrabold ${color}`}>{value}</p>
    </div>
);

export default App;