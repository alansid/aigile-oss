export interface Invite {
  valid: boolean;
  kind?: 'reset' | 'directory' | 'rejoin' | string;
  inviterName?: string;
  adminName?: string;
  groupName?: string;
  name?: string;
  role?: string;
  expiresAt?: string;
  directorySession?: boolean;
  workspace?: { id?: string };
  projects?: { id: string; name: string }[];
  presets?: { project: string; role?: string; title?: string }[];
}
