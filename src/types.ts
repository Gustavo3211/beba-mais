export type WaterSource = 'manual' | 'dispenser' | 'phone_tap' | 'iot';

export type WaterRecord = {
  id: string;
  date: string;
  amount: number;
  timestamp: string;
  source?: WaterSource;
  bottleId?: number | null;
  bottleName?: string | null;
  dispenserId?: string | null;
};

export type Settings = {
  goal: number;
  defaultCup: number;
};

export type Device = {
  code: string;
  addedAt: string;
};

export type PrivacySettings = {
  hideFromRankings: boolean;
  followersOnly: boolean;
};

export type UserProfile = {
  id: number;
  name: string;
  email: string;
  nfcTagUid: string | null;
  friendCode: string | null;
  settings: Settings;
  privacy: PrivacySettings;
  timezone: string;
  lastSeen: string | null;
};

export type BlockedUser = {
  id: number;
  name: string;
  friendCode: string | null;
  blockedAt: string | null;
};

export type Bottle = {
  id: number;
  tagUid: string;
  name: string;
  capacityMl: number;
  active: boolean;
  createdAt: string;
};

export type AuthMode = 'loading' | 'prompt' | 'guest' | 'authenticated';

export type OfflineQueueItem =
  | {
      id: string;
      type: 'add';
      payload: {
        idempotencyKey: string;
        amountMl: number;
        recordedAt: string;
        date: string;
        source: 'manual' | 'phone_tap';
        bottleId?: number | null;
      };
    }
  | {
      id: string;
      type: 'edit';
      payload: {
        recordId: string;
        amountMl: number;
      };
    }
  | {
      id: string;
      type: 'delete';
      payload: {
        recordId: string;
      };
    }
  | {
      id: string;
      type: 'settings';
      payload: Settings;
    };

export type AutomaticRuleId = 'idle' | 'critical' | 'habit' | 'muted';

export type AutomaticRuleConfig = {
  enabled: boolean;
  value: number;
  title: string;
  body: string;
};

export type CustomReminder = {
  id: string;
  title: string;
  message: string;
  hour: number;
  minute: number;
  days: number[];
  enabled: boolean;
};

export type SocialPushSettings = {
  tap: boolean;
  groupInvite: boolean;
  competition: boolean;
  weeklySummary: boolean;
};

export type ReminderSettings = {
  quietStart: string;
  quietEnd: string;
  dailyCap: number;
  automatic: Record<AutomaticRuleId, AutomaticRuleConfig>;
  custom: CustomReminder[];
  socialPush: SocialPushSettings;
  updatedAt: string;
};

export type AppState = {
  records: WaterRecord[];
  settings: Settings;
  devices: Device[];
  /** Última vez que o app foi aberto (ISO). Usado para as notificações. */
  lastSeen: string;
};
