// Report content and block users (channel messages and stories).
// The login token is added to axios requests by utils/apiAuth.
import axios from 'axios';

const API_URL = 'https://api.anytimehelp.co.in/api';

export type ContentType = 'message' | 'story';
export type ReportReason = 'spam' | 'abusive' | 'false_info' | 'other';

export interface BlockedUser {
  _id: string;
  name: string;
  role: string;
  profile_pic: string;
}

export const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: 'spam', label: 'Spam' },
  { key: 'abusive', label: 'Abusive or offensive' },
  { key: 'false_info', label: 'False information' },
  { key: 'other', label: 'Something else' },
];

export const reportContent = (type: ContentType, id: string, reason: ReportReason) =>
  axios.post(`${API_URL}/moderation/report`, { type, id, reason });

// Blocks the person who posted this message or story; returns their user id
export const blockAuthor = async (type: ContentType, id: string): Promise<string> =>
  (await axios.post(`${API_URL}/moderation/block`, { type, id })).data?.user_id || '';

export const unblockUser = (userId: string) => axios.delete(`${API_URL}/moderation/block/${userId}`);

export const fetchBlockedUsers = async (): Promise<BlockedUser[]> => {
  const res = await axios.get(`${API_URL}/moderation/blocked`);
  return Array.isArray(res.data) ? res.data : [];
};
