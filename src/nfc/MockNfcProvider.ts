import { NfcProvider } from './NfcProvider';

const HEX = '0123456789ABCDEF';

export function generateMockTagUid(): string {
  let code = 'NFC-';
  for (let i = 0; i < 6; i += 1) {
    code += HEX[Math.floor(Math.random() * HEX.length)];
  }
  return code;
}

class MockNfcProvider implements NfcProvider {
  mode = 'mock' as const;
  private listeners = new Set<(uid: string) => void>();

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async readTagUid(): Promise<string | null> {
    const uid = generateMockTagUid();
    this.emitTag(uid);
    return uid;
  }

  onTag(listener: (uid: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emitTag(uid?: string): string {
    const resolved = (uid?.trim() || generateMockTagUid()).toUpperCase();
    for (const listener of this.listeners) {
      listener(resolved);
    }
    return resolved;
  }
}

export const mockNfcProvider = new MockNfcProvider();
