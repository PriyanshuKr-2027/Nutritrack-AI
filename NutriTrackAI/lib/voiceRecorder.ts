// lib/voiceRecorder.ts
// Wrapper around expo-audio SDK 55 AudioRecorder.
// Uses setAudioModeAsync(), prepareToRecordAsync(), sync record(), and recorder.uri after stop().

import { AudioModule, RecordingPresets, setAudioModeAsync } from 'expo-audio';

export interface RecorderHandle {
  /** Stop recording early and return the saved file URI. */
  stop: () => Promise<string>;
  /** Cancel and clean up native recorder resources without returning a file. */
  cancel: () => Promise<void>;
}

const AUTO_STOP_MS = 15_000;

function releaseRecorder(recorder: InstanceType<typeof AudioModule.AudioRecorder>): void {
  try {
    const maybeReleasable = recorder as unknown as { release?: () => void };
    if (typeof maybeReleasable.release === 'function') {
      maybeReleasable.release();
    }
  } catch {
    // Ignore release errors during cleanup
  }
}

export async function startRecording(
  onAutoStop: (uri: string) => void,
): Promise<RecorderHandle> {
  // 1. Microphone permission
  const { granted } = await AudioModule.requestRecordingPermissionsAsync();
  if (!granted) {
    throw new Error('Microphone permission denied');
  }

  // 2. Configure audio mode (required on iOS for recording)
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
  });

  // 3. Create, prepare, and start recorder
  const recorder = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
  await recorder.prepareToRecordAsync();
  recorder.record();

  let stopped = false;

  const autoTimer = setTimeout(async () => {
    if (stopped) return;
    stopped = true;
    try {
      await recorder.stop();
      const uri = recorder.uri ?? '';
      onAutoStop(uri);
    } catch (e) {
      console.warn('[voiceRecorder] Auto-stop error:', e);
      onAutoStop('');
    } finally {
      releaseRecorder(recorder);
    }
  }, AUTO_STOP_MS);

  const stop = async (): Promise<string> => {
    if (stopped) return '';
    stopped = true;
    clearTimeout(autoTimer);
    try {
      await recorder.stop();
      return recorder.uri ?? '';
    } finally {
      releaseRecorder(recorder);
    }
  };

  const cancel = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    clearTimeout(autoTimer);
    try {
      await recorder.stop();
    } catch {
      // Ignore stop errors during unmount/cancel
    } finally {
      releaseRecorder(recorder);
    }
  };

  return { stop, cancel };
}
