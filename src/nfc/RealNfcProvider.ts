import { NfcProvider } from './NfcProvider';

/**
 * Provider real baseado em react-native-nfc-manager.
 * Importado sob demanda apenas quando EXPO_PUBLIC_NFC_MODE=real em Dev Build/APK nativo.
 */
class RealNfcProvider implements NfcProvider {
  mode = 'real' as const;
  private initialized = false;

  private async getManager() {
    const mod = await import('react-native-nfc-manager');
    const manager = mod.default;
    if (!this.initialized) {
      await manager.start();
      this.initialized = true;
    }
    return { manager, NfcTech: mod.NfcTech, NfcEvents: mod.NfcEvents };
  }

  async isAvailable(): Promise<boolean> {
    try {
      const { manager } = await this.getManager();
      return await manager.isSupported();
    } catch {
      return false;
    }
  }

  async readTagUid(): Promise<string | null> {
    const { manager, NfcTech } = await this.getManager();
    try {
      await manager.requestTechnology(NfcTech.Ndef);
      const tag = await manager.getTag();
      return tag?.id ? String(tag.id).toUpperCase() : null;
    } finally {
      await manager.cancelTechnologyRequest().catch(() => {});
    }
  }

  onTag(listener: (uid: string) => void): () => void {
    let active = true;
    let cleanupFn: (() => void) | null = null;

    this.getManager()
      .then(({ manager, NfcEvents }) => {
        if (!active) return;
        const handler = (tag: { id?: string } | null) => {
          if (tag?.id) listener(String(tag.id).toUpperCase());
        };
        manager.setEventListener(NfcEvents.DiscoverTag, handler);
        manager.registerTagEvent().catch(() => {});
        cleanupFn = () => {
          manager.setEventListener(NfcEvents.DiscoverTag, null);
          manager.unregisterTagEvent().catch(() => {});
        };
      })
      .catch(() => {});

    return () => {
      active = false;
      cleanupFn?.();
    };
  }
}

export const realNfcProvider = new RealNfcProvider();
