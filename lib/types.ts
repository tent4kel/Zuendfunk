export type Episode = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  presenters?: string;
  description?: string;
  detailUrl?: string;
  imageUrl?: string;
  streamUrl: string;
  hasAired: boolean;
};
