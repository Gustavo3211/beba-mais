import { mockNfcProvider } from './MockNfcProvider';
import { NfcMode, NfcProvider } from './NfcProvider';
import { realNfcProvider } from './RealNfcProvider';

export function getNfcMode(): NfcMode {
  return process.env.EXPO_PUBLIC_NFC_MODE === 'real' ? 'real' : 'mock';
}

export function getNfcProvider(): NfcProvider {
  return getNfcMode() === 'real' ? realNfcProvider : mockNfcProvider;
}

export type { NfcMode, NfcProvider };
export { mockNfcProvider };
