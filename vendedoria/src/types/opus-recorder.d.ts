declare module "opus-recorder" {
  export default class Recorder {
    static isRecordingSupported(): boolean;
    constructor(config: { encoderPath: string; numberOfChannels?: number; encoderSampleRate?: number; encoderApplication?: number; encoderBitRate?: number; streamPages?: boolean; mediaTrackConstraints?: boolean | MediaTrackConstraints });
    ondataavailable: (dados: ArrayBuffer | Uint8Array) => void;
    start(): Promise<void>;
    stop(): Promise<void>;
    close(): Promise<void>;
  }
}
