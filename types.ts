import { LucideIcon } from 'lucide-react';

export interface ServiceItem {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  /** If set, this is a sub-service shown under the parent's card rather than as its own top-level card. */
  parent?: string;
  /**
   * Set on hub services that have no per-city combo pages (no SERVICE_CITY_CONTENT entry),
   * e.g. the 24/7 hub. City cross-links point at the hub page instead of /service/:id/:city,
   * which would 404 because only combos with content get prerendered.
   */
  noCityPages?: boolean;
}

export interface Testimonial {
  id: number;
  name: string;
  role: string;
  content: string;
  rating: number;
}

export interface GoogleReview {
  id: number;
  name: string;
  /** Relative time string shown under the name, e.g. "2 weeks ago". */
  timeAgo: string;
  content: string;
  rating: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  timestamp: Date;
}

export enum LoadingState {
  IDLE = 'IDLE',
  LOADING = 'LOADING',
  SUCCESS = 'SUCCESS',
  ERROR = 'ERROR'
}