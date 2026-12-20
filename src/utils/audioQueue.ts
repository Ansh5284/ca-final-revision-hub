import type { RevisionArtifact } from '../types/archive';

export const AUDIO_PLAYBACK_SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;
export const DEFAULT_AUDIO_PLAYBACK_SPEED = 1.5;

export interface AudioQueueItem {
  artifact: RevisionArtifact;
  chapterTitle: string;
}

export interface AudioQueueState {
  items: AudioQueueItem[];
  currentIndex: number; // -1 when empty
  speed: number;
}

export function createInitialAudioQueueState(): AudioQueueState {
  return {
    items: [],
    currentIndex: -1,
    speed: DEFAULT_AUDIO_PLAYBACK_SPEED,
  };
}

/**
 * Starts playing an audio track immediately in the background player.
 * If already in the queue, jumps to it; otherwise inserts it right after the current track (or at 0).
 */
export function playAudioNow(state: AudioQueueState, item: AudioQueueItem): AudioQueueState {
  const existingIdx = state.items.findIndex((entry) => entry.artifact.id === item.artifact.id);
  if (existingIdx !== -1) {
    return {
      ...state,
      currentIndex: existingIdx,
    };
  }

  if (state.items.length === 0 || state.currentIndex < 0) {
    return {
      ...state,
      items: [item],
      currentIndex: 0,
    };
  }

  const insertAt = Math.min(state.items.length, state.currentIndex + 1);
  const nextItems = [...state.items];
  nextItems.splice(insertAt, 0, item);
  return {
    ...state,
    items: nextItems,
    currentIndex: insertAt,
  };
}

/**
 * Appends an audio track to the end of the queue without interrupting playback.
 * If the queue is currently empty, activates the newly queued track at index 0.
 */
export function enqueueAudioTrack(
  state: AudioQueueState,
  item: AudioQueueItem,
): { state: AudioQueueState; added: boolean } {
  const exists = state.items.some((entry) => entry.artifact.id === item.artifact.id);
  if (exists) {
    return { state, added: false };
  }

  const nextItems = [...state.items, item];
  const nextIndex = state.currentIndex === -1 ? 0 : state.currentIndex;
  return {
    state: {
      ...state,
      items: nextItems,
      currentIndex: nextIndex,
    },
    added: true,
  };
}

export function selectAudioQueueIndex(state: AudioQueueState, index: number): AudioQueueState {
  if (index < 0 || index >= state.items.length) return state;
  return {
    ...state,
    currentIndex: index,
  };
}

export function advanceAudioQueue(
  state: AudioQueueState,
  direction: 'next' | 'prev',
): { state: AudioQueueState; changed: boolean } {
  if (state.items.length === 0 || state.currentIndex < 0) {
    return { state, changed: false };
  }

  const target = direction === 'next' ? state.currentIndex + 1 : state.currentIndex - 1;
  if (target < 0 || target >= state.items.length) {
    return { state, changed: false };
  }

  return {
    state: {
      ...state,
      currentIndex: target,
    },
    changed: true,
  };
}

export function removeFromAudioQueue(
  state: AudioQueueState,
  artifactId: string,
): AudioQueueState {
  const removeIdx = state.items.findIndex((entry) => entry.artifact.id === artifactId);
  if (removeIdx === -1) return state;

  const nextItems = state.items.filter((_, idx) => idx !== removeIdx);
  if (nextItems.length === 0) {
    return {
      ...state,
      items: [],
      currentIndex: -1,
    };
  }

  let nextIndex = state.currentIndex;
  if (removeIdx < state.currentIndex) {
    nextIndex = state.currentIndex - 1;
  } else if (removeIdx === state.currentIndex) {
    nextIndex = Math.min(state.currentIndex, nextItems.length - 1);
  }

  return {
    ...state,
    items: nextItems,
    currentIndex: nextIndex,
  };
}

export function reorderAudioQueue(
  state: AudioQueueState,
  fromIndex: number,
  toIndex: number,
): AudioQueueState {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= state.items.length ||
    toIndex >= state.items.length ||
    fromIndex === toIndex
  ) {
    return state;
  }

  const currentId = state.items[state.currentIndex]?.artifact.id ?? null;
  const nextItems = [...state.items];
  const [moved] = nextItems.splice(fromIndex, 1);
  nextItems.splice(toIndex, 0, moved);

  const nextIndex = currentId
    ? nextItems.findIndex((entry) => entry.artifact.id === currentId)
    : state.currentIndex;

  return {
    ...state,
    items: nextItems,
    currentIndex: nextIndex,
  };
}

export function clearAudioQueue(state: AudioQueueState): AudioQueueState {
  return {
    ...state,
    items: [],
    currentIndex: -1,
  };
}
