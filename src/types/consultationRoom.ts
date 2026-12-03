export interface MeetingParticipant {
  id: string;
  name: string;
  role: string;
  isHost?: boolean;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
  joinedAt?: string;
  [key: string]: any;
}

export interface MeetingDocumentReview {
  id: string;
  name: string;
  fileName?: string;
  url?: string;
  mimeType?: string;
  pageCount?: number;
  watermarkText?: string;
  status?: string;
  annotations?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface MeetingChatMessage {
  id: string;
  senderId?: string;
  senderName: string;
  senderRole?: string;
  message: string;
  text?: string;
  timestamp: string;
  [key: string]: any;
}

export interface ConsultationRoom {
  id: string;
  appointmentId?: string;
  clientId?: string;
  title?: string;
  status: string;
  roomCode?: string;
  participants?: MeetingParticipant[];
  documents?: MeetingDocumentReview[];
  messages?: MeetingChatMessage[];
  scheduledStart?: string;
  scheduledEnd?: string;
  [key: string]: any;
}
