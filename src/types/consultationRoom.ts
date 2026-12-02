export interface MeetingParticipant {
  id: string;
  name: string;
  role: string;
  joinedAt?: string;
  isMuted?: boolean;
  isCameraOff?: boolean;
  [key: string]: any;
}

export interface MeetingDocumentReview {
  id: string;
  documentId: string;
  fileName: string;
  pageCount?: number;
  watermarkedUrl?: string;
  status?: string;
  [key: string]: any;
}

export interface MeetingChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  content: string;
  timestamp: string;
  [key: string]: any;
}

export interface ConsultationRoom {
  id: string;
  appointmentId?: string;
  clientId?: string;
  title?: string;
  status: 'waiting' | 'active' | 'ended';
  participants: MeetingParticipant[];
  documents: MeetingDocumentReview[];
  messages: MeetingChatMessage[];
  [key: string]: any;
}
