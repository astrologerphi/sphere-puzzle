import type { Quat } from '../core/math.js';
import type { CameraView, OrbitCamera, ProjectionMode } from '../render/camera.js';
import { DEFAULT_SHAPES } from './shapes.js';
import type { Placement, PuzzleStore } from './store.js';

const STORAGE_KEY = 'sphere-puzzle:v1';
const VERSION = 1;
const SAVE_DELAY_MS = 250;
const CAMERA_POLL_MS = 1000;

interface SavedPiece {
    name: string;
    orientation: Quat;
    r: number;
}

interface SavedState {
    version: number;
    pieces: SavedPiece[];
    showStars?: boolean;
    showLines?: boolean;
    showFill?: boolean;
    showCenterRays: boolean;
    showSphere?: boolean;
    showAxes?: boolean;
    camera?: CameraView;
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function readStorage(): unknown {
    try {
        const text = localStorage.getItem(STORAGE_KEY);
        return text === null ? null : JSON.parse(text);
    } catch (error) {
        console.warn('Ignoring unreadable saved puzzle state:', error);
        return null;
    }
}

function parseCamera(value: unknown): CameraView | null {
    if (!isRecord(value)) return null;
    const { yaw, pitch, distance, projection } = value;
    if (!isFiniteNumber(yaw) || !isFiniteNumber(pitch) || !isFiniteNumber(distance)) return null;
    const mode: ProjectionMode | undefined =
        projection === 'perspective' || projection === 'orthographic' ? projection : undefined;
    return mode ? { yaw, pitch, distance, projection: mode } : { yaw, pitch, distance };
}

/**
 * Load the saved puzzle into the store (falling back to the default shapes when nothing valid
 * is saved), then keep localStorage in sync with every change.
 */
export function setupPersistence(store: PuzzleStore, camera: OrbitCamera): void {
    const saved = readStorage();
    const placements = new Map<string, Placement>();

    if (isRecord(saved) && saved.version === VERSION && Array.isArray(saved.pieces)) {
        for (const entry of saved.pieces as unknown[]) {
            if (!isRecord(entry) || typeof entry.name !== 'string') continue;
            const { orientation, r } = entry;
            if (!Array.isArray(orientation) || orientation.length !== 4) continue;
            if (!orientation.every(isFiniteNumber) || !isFiniteNumber(r)) continue;
            placements.set(entry.name, { orientation: orientation as Quat, r });
        }
        if (typeof saved.showStars === 'boolean') store.setShowStars(saved.showStars);
        if (typeof saved.showLines === 'boolean') store.setShowLines(saved.showLines);
        if (typeof saved.showFill === 'boolean') store.setShowFill(saved.showFill);
        if (saved.showCenterRays === true) store.setShowCenterRays(true);
        if (typeof saved.showSphere === 'boolean') store.setShowSphere(saved.showSphere);
        if (typeof saved.showAxes === 'boolean') store.setShowAxes(saved.showAxes);
        const view = parseCamera(saved.camera);
        if (view) camera.restoreView(view);
    }
    store.reset(DEFAULT_SHAPES, placements);

    let lastWritten = '';
    const save = () => {
        const state: SavedState = {
            version: VERSION,
            pieces: store.pieces.map(piece => ({
                name: piece.name,
                orientation: piece.targetOrientation,
                r: piece.targetR,
            })),
            showStars: store.showStars,
            showLines: store.showLines,
            showFill: store.showFill,
            showCenterRays: store.showCenterRays,
            showSphere: store.showSphere,
            showAxes: store.showAxes,
            camera: camera.viewState,
        };
        const text = JSON.stringify(state);
        if (text === lastWritten) return;
        try {
            localStorage.setItem(STORAGE_KEY, text);
            lastWritten = text;
        } catch (error) {
            console.warn('Could not save puzzle state:', error);
        }
    };

    let timer = 0;
    store.subscribe(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(save, SAVE_DELAY_MS);
    });
    // the camera has no change events; poll it cheaply (save() skips identical states)
    window.setInterval(save, CAMERA_POLL_MS);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') save();
    });
    save();
}
