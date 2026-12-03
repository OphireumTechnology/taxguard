export interface ConsultationRoom {
  id: string;
  roomId?: string;
  appointmentId?: string;
  title?: string;
  status: 'scheduled' | 'waiting' | 'active' | 'ended' | string;
  hostName?: string;
  clientName?: string;
  scheduledAt?: string;
  documents?: MeetingDocumentReview[];
  participants?: MeetingParticipant[];
  [key: string]: any;
}

export interface MeetingParticipant {
  id: string;
  userId?: string;
  name: string;
  role: 'host' | 'participant' | 'client' | 'advisor' | string;
  status?: 'waiting' | 'admitted' | 'connected' | 'left' | string;
  audioMuted?: boolean;
  videoMuted?: boolean;
  [key: string]: any;
}

export interface MeetingDocumentReview {
  id: string;
  documentId?: string;
  title?: string;
  fileName?: string;
  mimeType?: string;
  watermarkText?: string;
  url?: string;
  status?: string;
  [key: string]: any;
}

export interface MeetingChatMessage {
  id: string;
  senderId?: string;
  senderName: string;
  senderRole?: string;
  content: string;
  timestamp: string;
  [key: string]: any;
}
