import type { MediaFile } from "./media";

export type VoiceLanguage = "JP" | "JP_R18" | "KR";

export type AudioVariant =
    | { state: "ready"; file: MediaFile; durationSeconds: number }
    | { state: "unavailable"; reason: string };

export interface AudioMedia {
    kind: "audio";
    role: "voice" | "effect" | "music";
    variants: Partial<Record<VoiceLanguage | "default", AudioVariant>>;
}

export type AudioEndPolicy =
    | { mode: "let-finish" }
    | { mode: "stop" }
    | { mode: "fade"; seconds: number };

export interface AudioCue {
    id: string;
    mediaId: string;
    start: number;
    sourceWindowSeconds: number;
    offsetSeconds: number;
    gain: number;
    clipEndPolicy: AudioEndPolicy;
    repeatEverySeconds?: number;
    choices?: Array<{ offsetSeconds: number; durationSeconds: number }>;
}
