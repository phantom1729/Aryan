
export enum Persona {
  DIDI = 'DIDI',
  BHAIYA = 'BHAIYA'
}

export interface Message {
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
}

export interface AudioConfig {
  voiceName: string;
  systemInstruction: string;
}
