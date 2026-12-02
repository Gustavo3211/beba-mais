export type NfcMode = 'mock' | 'real';

export interface NfcProvider {
  mode: NfcMode;
  isAvailable(): Promise<boolean>;
  readTagUid(): Promise<string | null>;
  onTag(listener: (uid: string) => void): () => void;
}
