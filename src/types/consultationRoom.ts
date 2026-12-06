export interface MeetingParticipant {
  id: string;
  userId?: string;
  userName: string;
  name?: string;
  role: string;
  status: 'waiting' | 'in_meeting' | 'disconnected' | string;
  joinedAt?: string;
  isPresent?: boolean;
}

export interface MeetingReviewerNote {
  id: string;
  authorName: string;
  isInternal: boolean;
  text: string;
  createdAt?: string;
}

export interface MeetingDocumentReview {
  id: string;
  documentId?: string;
  title: string;
  docType: string;
  taxYear: number;
  totalPages: number;
  pageCount?: number;
  fileName?: string;
  sampleContent?: string;
  watermarkText?: string;
  url?: string;
  approved?: boolean;
  reviewerNotes?: MeetingReviewerNote[];
  clientAcknowledged?: boolean;
  clientAcknowledgmentTimestamp?: string;
}

export interface MeetingChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  text: string;
  body?: string;
  timestamp: string;
  sentAt?: string;
}

export interface ConsultationRoom {
  id: string;
  roomId?: string;
  appointmentId?: string;
  title: string;
  referenceCode: string;
  hostName?: string;
  clientName?: string;
  status: 'waiting' | 'active' | 'ended' | string;
  participants: MeetingParticipant[];
  documents: MeetingDocumentReview[];
  messages: MeetingChatMessage[];
}
