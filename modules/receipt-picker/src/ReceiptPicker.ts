import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * vc14: optional receipt photo for an expense. Uses Android's own photo picker (no
 * permissions); the chosen image is copied into the app's private storage. Never
 * exported, never synced. In builds without the native module every call degrades to
 * "not available" instead of failing.
 */
interface NativeReceiptPicker {
  pick(): Promise<string | null>;
  remove(uri: string): Promise<boolean>;
}

const Native = requireOptionalNativeModule<NativeReceiptPicker>('ReceiptPicker');

export const ReceiptPicker = {
  available: Native != null,

  /** Resolves a file:// URI of the private copy, or null if cancelled / unavailable. */
  async pick(): Promise<string | null> {
    if (!Native) return null;
    try {
      const uri = await Native.pick();
      return typeof uri === 'string' && uri.startsWith('file://') ? uri : null;
    } catch {
      return null;
    }
  },

  async remove(uri: string | null | undefined): Promise<void> {
    if (!Native || !uri) return;
    try {
      await Native.remove(uri);
    } catch {
      /* already gone */
    }
  },
};
